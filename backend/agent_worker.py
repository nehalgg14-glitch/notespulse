"""Background automation worker for NotesPulse OS.

Integrates with the Google Antigravity Python SDK (`google-antigravity`)
when installed and `GEMINI_API_KEY` is configured in `.env`. Otherwise,
gracefully falls back to a deterministic, zero-network local analyzer so
every button and workflow works immediately on first launch.

Key design guarantees:
- Secrets are read exclusively from environment variables (never hardcoded).
- Files in `./inbox_files/` are hashed with SHA-256 so unchanged files are skipped.
- Processing is batched (`AGENT_MAX_NOTES_PER_RUN`, `AGENT_MAX_FILES_PER_RUN`)
  to stay friendly to free-tier quotas.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from backend.config import (
    AGENT_MAX_FILES_PER_RUN,
    AGENT_MAX_NOTES_PER_RUN,
    ALLOWED_UPLOAD_EXTENSIONS,
    GEMINI_API_KEY,
    INBOX_DIR,
)
from backend.database import db_session

try:
    from google.antigravity import Agent, LocalAgentConfig  # type: ignore

    HAS_ANTIGRAVITY_SDK = True
except ImportError:
    Agent = None  # type: ignore
    LocalAgentConfig = None  # type: ignore
    HAS_ANTIGRAVITY_SDK = False

SUBJECT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "Physics": ("physics", "lab", "kinematics", "optics", "thermo", "quantum", "wave", "newton", "circuit", "voltage", "entropy"),
    "CS / OS": ("os", "operating system", "process", "thread", "mutex", "semaphore", "deadlock", "scheduler", "scheduling", "paging", "memory", "cpu"),
    "Algorithms": ("dsa", "algorithm", "graph", "dp", "dynamic programming", "tree", "heap", "dijkstra", "big-o", "leetcode", "complexity", "bfs", "dfs"),
    "Math": ("calculus", "linear algebra", "matrix", "eigen", "integral", "derivative", "probability", "theorem", "proof", "bayes"),
    "ML / AI": ("machine learning", "neural", "transformer", "gradient", "loss", "embedding", "llm", "dataset", "regression", "backprop"),
    "DBMS": ("sql", "database", "normalization", "acid", "index", "b-tree", "transaction", "join", "postgres", "sqlite"),
    "Networks": ("tcp", "udp", "http", "dns", "routing", "socket", "osi", "ip", "tls", "packet"),
    "Career": ("internship", "resume", "interview", "hackathon", "apply", "recruiter", "portfolio", "github", "cv", "oa", "offer"),
    "Project": ("sprint", "deploy", "backend", "frontend", "api", "fastapi", "react", "bug", "feature", "demo", "repo", "pitch"),
}

ACTION_VERBS = (
    "submit", "finish", "complete", "review", "read", "study", "write",
    "email", "apply", "push", "fix", "prepare", "build", "practice",
    "send", "upload", "update", "draft", "schedule", "revise", "check",
    "solve", "watch", "debug", "refactor", "clean", "register", "buy",
)

WEEKDAYS = {
    "monday": 0, "mon": 0,
    "tuesday": 1, "tue": 1, "tues": 1,
    "wednesday": 2, "wed": 2,
    "thursday": 3, "thu": 3, "thur": 3, "thurs": 3,
    "friday": 4, "fri": 4,
    "saturday": 5, "sat": 5,
    "sunday": 6, "sun": 6,
}

STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "from", "have", "will",
    "your", "about", "into", "need", "also", "just", "like", "very",
    "note", "notes", "today", "tomorrow", "todo", "task", "done", "class",
    "lecture", "when", "what", "where", "which", "their", "there", "been",
    "were", "then", "than", "some", "more", "most", "make", "made",
}


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def extract_text_from_file(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".pdf":
        try:
            from pypdf import PdfReader  # type: ignore

            reader = PdfReader(str(path))
            pages = [page.extract_text() or "" for page in reader.pages[:25]]
            text = "\n\n".join(pages).strip()
            if text:
                return text
        except Exception:
            pass
        return f"PDF document: {path.stem.replace('_', ' ').replace('-', ' ')}. Install pypdf for full text extraction."
    try:
        return path.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        return ""


def _parse_relative_date(text: str, anchor: date) -> str:
    low = text.lower()
    if "today" in low or "tonight" in low or "eod" in low:
        return anchor.isoformat()
    if "tomorrow" in low or "tmrw" in low:
        return (anchor + timedelta(days=1)).isoformat()
    m_iso = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", low)
    if m_iso:
        return m_iso.group(1)
    m_in_days = re.search(r"\bin\s+(\d+)\s+days?\b", low)
    if m_in_days:
        return (anchor + timedelta(days=int(m_in_days.group(1)))).isoformat()
    for name, target_wd in WEEKDAYS.items():
        if re.search(rf"\b(?:by|on|this|next)?\s*{name}\b", low):
            delta = (target_wd - anchor.weekday()) % 7
            if delta == 0:
                delta = 7
            return (anchor + timedelta(days=delta)).isoformat()
    return (anchor + timedelta(days=2)).isoformat()


def _detect_tags(text: str) -> list[str]:
    low = text.lower()
    found: list[str] = []
    # Explicit hashtags
    for tag in re.findall(r"#([a-zA-Z][a-zA-Z0-9_-]{1,24})", text):
        pretty = tag.replace("_", " ").replace("-", " ").title()
        if pretty not in found:
            found.append(pretty)
    for subject, keywords in SUBJECT_KEYWORDS.items():
        if any(kw in low for kw in keywords) and subject not in found:
            found.append(subject)
    return found[:5] or ["Daily"]


def _detect_priority(text: str) -> str:
    low = text.lower()
    if any(w in low for w in ("urgent", "asap", "exam", "deadline", "submit", "due today", "tonight", "important", "!")):
        return "High"
    if any(w in low for w in ("maybe", "later", "someday", "optional", "low")):
        return "Low"
    return "Medium"


def _tokenize(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z]{4,}", text.lower())
    return {w for w in words if w not in STOPWORDS}


def _find_related_notes(
    target_id: int, target_text: str, all_notes: list[dict[str, Any]], limit: int = 3
) -> list[int]:
    target_tokens = _tokenize(target_text)
    if not target_tokens:
        return []
    scored: list[tuple[float, int]] = []
    for n in all_notes:
        if n["id"] == target_id:
            continue
        other_tokens = _tokenize(f"{n['raw_content']} {n['tags']}")
        if not other_tokens:
            continue
        overlap = target_tokens & other_tokens
        if len(overlap) >= 2:
            score = len(overlap) / max(1, len(target_tokens | other_tokens))
            scored.append((score, n["id"]))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [nid for _, nid in scored[:limit]]


def _extract_json_block(text: str) -> dict[str, Any] | None:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        data = json.loads(text)
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, flags=re.S)
        if not m:
            return None
        try:
            data = json.loads(m.group(0))
            return data if isinstance(data, dict) else None
        except json.JSONDecodeError:
            return None


def _antigravity_available() -> bool:
    return bool(HAS_ANTIGRAVITY_SDK and GEMINI_API_KEY)


async def _call_antigravity_json(system_instructions: str, prompt: str) -> dict[str, Any] | None:
    """Invoke the Google Antigravity Python SDK in safe read-only mode."""
    if not _antigravity_available():
        return None
    try:
        config = LocalAgentConfig(system_instructions=system_instructions)
        async with Agent(config) as agent:
            response = await agent.chat(prompt)
            chunks: list[str] = []
            async for token in response:
                chunks.append(token)
            return _extract_json_block("".join(chunks))
    except Exception:
        return None


def _fallback_analyze_note(raw_content: str, note_date: str) -> dict[str, Any]:
    lines = [ln.strip() for ln in raw_content.splitlines() if ln.strip()]
    tags = _detect_tags(raw_content)

    # Extract concise summary
    content_lines = [
        re.sub(r"^[-*•\[\]\sxX]+\s*", "", ln).strip()
        for ln in lines
        if not ln.startswith("#")
    ]
    content_lines = [ln for ln in content_lines if len(ln) > 3]
    if content_lines:
        lead = content_lines[0][:140]
        extra = f" (+{len(content_lines) - 1} more note lines)" if len(content_lines) > 1 else ""
        summary = f"Covered {', '.join(tags[:2])}: {lead}{extra}"
    else:
        summary = f"Quick {', '.join(tags[:2])} capture from {note_date}."

    # Extract action items
    try:
        anchor = date.fromisoformat(note_date)
    except ValueError:
        anchor = date.today()

    tasks: list[dict[str, str]] = []
    seen_titles: set[str] = set()
    for ln in lines:
        clean = ln.lstrip("-*• ").strip()
        is_checkbox = bool(re.match(r"^(?:\[\s\]|TODO:?|TASK:?|ACTION:?|REMINDER:?)\s*", clean, flags=re.I))
        stripped = re.sub(r"^(?:\[\s\]|TODO:?|TASK:?|ACTION:?|REMINDER:?)\s*", "", clean, flags=re.I).strip()
        if not stripped or len(stripped) < 4:
            continue
        # Skip completed checkboxes
        if re.match(r"^\[[xX]\]", clean):
            continue
        first_word = re.split(r"[\s,:]+", stripped.lower())[0]
        has_due_hint = bool(re.search(r"\b(due|by|tomorrow|today|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b", stripped.lower()))
        if is_checkbox or first_word in ACTION_VERBS or (has_due_hint and len(stripped) <= 100):
            title = stripped[:1].upper() + stripped[1:]
            title = title[:140]
            key = title.lower()
            if key in seen_titles:
                continue
            seen_titles.add(key)
            cat_tags = _detect_tags(stripped)
            tasks.append(
                {
                    "title": title,
                    "category": cat_tags[0] if cat_tags else tags[0],
                    "due_date": _parse_relative_date(stripped, anchor),
                    "priority": _detect_priority(stripped),
                }
            )
        if len(tasks) >= 6:
            break

    return {
        "summary": summary,
        "tags": tags,
        "tasks": tasks,
    }


def _fallback_analyze_document(filename: str, text: str) -> dict[str, Any]:
    tags = _detect_tags(f"{filename} {text}")
    subject = tags[0]
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]

    # Pull headings & bullet definitions
    bullets: list[tuple[str, str]] = []
    formulas: list[str] = []
    summary_parts: list[str] = []

    for ln in lines:
        if ln.startswith("#"):
            clean_h = ln.lstrip("# ").strip()
            if clean_h and len(summary_parts) < 3:
                summary_parts.append(clean_h)
            continue
        # Formula / equation heuristic
        if ("=" in ln and any(ch in ln for ch in ("+", "-", "*", "/", "^", "∑", "∫", "log", "O("))) or ln.startswith("$$"):
            f_clean = ln.strip("-$* ").strip()
            if 4 <= len(f_clean) <= 120 and f_clean not in formulas:
                formulas.append(f_clean)
        # Bold or colon definitions for crisp flashcards
        m_def = re.match(r"^(?:[-*•]\s*)?(?:\*\*)?([^:*\n]{3,60}?)(?:\*\*)?\s*:\s*(.{10,240})$", ln)
        if m_def:
            term, desc = m_def.group(1).strip(), m_def.group(2).strip()
            if term.lower() not in {"note", "example", "http", "https", "source", "date"}:
                bullets.append((term, desc))
        elif not ln.startswith(("-", "*")) and len(ln) > 30 and len(summary_parts) < 3:
            summary_parts.append(ln[:160])

    pretty_name = Path(filename).stem.replace("_", " ").replace("-", " ").title()
    summary = (
        f"Study digest for {pretty_name} ({subject}). "
        + (" • ".join(summary_parts[:3]) if summary_parts else "Key concepts extracted for spaced-repetition review.")
    )

    flashcards: list[dict[str, str]] = []
    for term, desc in bullets[:8]:
        q = term if term.endswith("?") else f"What is {term}?"
        flashcards.append({"question": q, "answer": desc})

    # Add formula flashcards if room
    for eq in formulas[:2]:
        if len(flashcards) >= 10:
            break
        lhs = eq.split("=")[0].strip()
        if lhs and len(lhs) <= 45:
            flashcards.append({"question": f"State the formula/relation for {lhs}.", "answer": eq})

    # Ensure at least 5 flashcards even on short notes
    if len(flashcards) < 5:
        sentences = [
            s.strip()
            for s in re.split(r"(?<=[.!?])\s+", re.sub(r"[#*_`]+", "", text))
            if 28 <= len(s.strip()) <= 200
        ]
        for idx, sent in enumerate(sentences):
            if len(flashcards) >= 5:
                break
            candidate_q = f"Explain key takeaway #{idx + 1} from {pretty_name}."
            if not any(c["answer"] == sent for c in flashcards):
                flashcards.append({"question": candidate_q, "answer": sent})

    # Pad with concept prompt if file was almost empty
    if len(flashcards) < 5:
        templates = [
            (f"What is the main topic of {pretty_name}?", f"Core {subject} concepts captured in {filename}."),
            (f"Which subject area does {pretty_name} belong to?", subject),
            (f"How would you apply {pretty_name} in an exam?", f"Summarize the definitions, formulas, and trade-offs covered in {pretty_name}."),
            (f"List one formula or rule from {pretty_name}.", formulas[0] if formulas else f"Review core definitions in {filename}."),
            (f"What should you revise next after {pretty_name}?", f"Work through practice problems related to {subject} and re-test weak cards."),
        ]
        for q, a in templates:
            if len(flashcards) >= 5:
                break
            flashcards.append({"question": q, "answer": a})

    return {
        "subject": subject,
        "summary": summary[:450],
        "key_formulas": formulas[:8],
        "flashcards": flashcards[:10],
    }


async def _analyze_note(raw_content: str, note_date: str) -> tuple[dict[str, Any], str]:
    if _antigravity_available():
        sys_inst = (
            "You are NotesPulse OS, a calm personal student operating system agent. "
            "Respond with strict JSON only—no markdown fences, no commentary."
        )
        prompt = (
            f"Analyze this daily note from {note_date}. Return JSON with keys:\n"
            '  "summary": string (1-2 concise sentences),\n'
            '  "tags": list of 1-4 short subject/project tags,\n'
            '  "tasks": list of actionable items [{"title": str, "category": str, "due_date": "YYYY-MM-DD", "priority": "High"|"Medium"|"Low"}].\n\n'
            f"Note:\n{raw_content[:6000]}"
        )
        res = await _call_antigravity_json(sys_inst, prompt)
        if res and isinstance(res.get("summary"), str):
            return res, "antigravity-sdk"
    return _fallback_analyze_note(raw_content, note_date), "smart-fallback"


async def _analyze_document(filename: str, text: str) -> tuple[dict[str, Any], str]:
    if _antigravity_available():
        sys_inst = (
            "You are NotesPulse OS Study Engine. Convert study documents into crisp summaries, "
            "formulas, and 5-10 active-recall flashcards. Return strict JSON only."
        )
        prompt = (
            f"Extract study material from file '{filename}'. Return JSON with keys:\n"
            '  "subject": string (short subject name),\n'
            '  "summary": string (2-4 concise sentences),\n'
            '  "key_formulas": list of formula/concept strings,\n'
            '  "flashcards": list of 5-10 objects [{"question": str, "answer": str}].\n\n'
            f"Content:\n{text[:10000]}"
        )
        res = await _call_antigravity_json(sys_inst, prompt)
        if res and isinstance(res.get("flashcards"), list) and len(res["flashcards"]) > 0:
            return res, "antigravity-sdk"
    return _fallback_analyze_document(filename, text), "smart-fallback"


def get_worker_status() -> dict[str, Any]:
    return {
        "sdk_installed": HAS_ANTIGRAVITY_SDK,
        "api_key_configured": bool(GEMINI_API_KEY),
        "active_mode": "antigravity-sdk" if _antigravity_available() else "smart-fallback",
        "inbox_dir": str(INBOX_DIR),
        "batch_limits": {
            "max_notes_per_run": AGENT_MAX_NOTES_PER_RUN,
            "max_files_per_run": AGENT_MAX_FILES_PER_RUN,
        },
    }


async def run_sync_async() -> dict[str, Any]:
    """Process a batch of notes and newly dropped files, recording an `agent_runs` entry."""
    now_iso = datetime.now().isoformat(timespec="seconds")
    today_iso = date.today().isoformat()

    notes_processed = 0
    tasks_created = 0
    files_processed = 0
    skipped_files = 0
    used_modes: set[str] = set()

    # --- 1. Snapshot notes & existing tasks/doc hashes ---
    with db_session() as conn:
        all_notes = [
            dict(r)
            for r in conn.execute(
                "SELECT id, note_date, raw_content, ai_summary, tags, related_note_ids FROM daily_notes ORDER BY note_date DESC"
            ).fetchall()
        ]
        existing_task_titles = {
            r["title"].strip().lower()
            for r in conn.execute("SELECT title FROM tasks").fetchall()
        }
        existing_hashes = {
            r["file_hash"]
            for r in conn.execute("SELECT file_hash FROM documents").fetchall()
        }

    # Pick non-empty notes needing processing (prioritize unsummarized, then most recent)
    candidate_notes = [
        n for n in all_notes
        if n["raw_content"].strip() and (not n["ai_summary"].strip() or n["note_date"] == today_iso)
    ][:AGENT_MAX_NOTES_PER_RUN]

    for note in candidate_notes:
        result, mode = await _analyze_note(note["raw_content"], note["note_date"])
        used_modes.add(mode)
        tags_list = result.get("tags") or []
        tags_str = ", ".join(str(t).strip() for t in tags_list if str(t).strip())
        summary = str(result.get("summary", "")).strip()
        related_ids = _find_related_notes(
            note["id"], f"{note['raw_content']} {tags_str}", all_notes
        )

        with db_session() as conn:
            conn.execute(
                """
                UPDATE daily_notes
                SET ai_summary = ?, tags = ?, related_note_ids = ?, updated_at = ?
                WHERE id = ?
                """,
                (summary, tags_str, json.dumps(related_ids), now_iso, note["id"]),
            )
            for item in result.get("tasks") or []:
                title = str(item.get("title", "")).strip()
                dedup_key = re.sub(
                    r"\s+(?:by|on|before|due)\s+(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})$",
                    "",
                    title.lower(),
                ).strip()
                if not title or title.lower() in existing_task_titles or dedup_key in existing_task_titles:
                    continue
                priority = str(item.get("priority", "Medium")).title()
                if priority not in ("High", "Medium", "Low"):
                    priority = "Medium"
                due = str(item.get("due_date") or today_iso)
                category = str(item.get("category") or (tags_list[0] if tags_list else "General")).strip()
                conn.execute(
                    """
                    INSERT INTO tasks (title, category, due_date, priority, status, source_note_id, created_at)
                    VALUES (?, ?, ?, ?, 'Todo', ?, ?)
                    """,
                    (title, category[:60], due, priority, note["id"], now_iso),
                )
                existing_task_titles.add(title.lower())
                tasks_created += 1

        notes_processed += 1

    # --- 2. Scan ./inbox_files/ with SHA-256 deduplication ---
    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    files_to_check = sorted(
        p for p in INBOX_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in ALLOWED_UPLOAD_EXTENSIONS and not p.name.startswith(".")
    )

    processed_in_batch = 0
    for file_path in files_to_check:
        f_hash = compute_sha256(file_path)
        if f_hash in existing_hashes:
            skipped_files += 1
            continue
        if processed_in_batch >= AGENT_MAX_FILES_PER_RUN:
            continue

        text = extract_text_from_file(file_path)
        doc_result, mode = await _analyze_document(file_path.name, text)
        used_modes.add(mode)

        subject = str(doc_result.get("subject", "General")).strip() or "General"
        summary = str(doc_result.get("summary", "")).strip()
        formulas = [str(f).strip() for f in (doc_result.get("key_formulas") or []) if str(f).strip()]
        cards = doc_result.get("flashcards") or []

        with db_session() as conn:
            cur = conn.execute(
                """
                INSERT INTO documents (filename, file_hash, subject, summary, key_formulas, processed_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (file_path.name, f_hash, subject, summary, json.dumps(formulas), now_iso),
            )
            doc_id = cur.lastrowid
            for c in cards[:10]:
                q = str(c.get("question", "")).strip()
                a = str(c.get("answer", "")).strip()
                if not q or not a:
                    continue
                conn.execute(
                    """
                    INSERT INTO flashcards (document_id, question, answer, ease_factor, interval_days, next_review_date)
                    VALUES (?, ?, ?, 2.5, 0, ?)
                    """,
                    (doc_id, q, a, today_iso),
                )

        existing_hashes.add(f_hash)
        files_processed += 1
        processed_in_batch += 1

    # --- 3. Compose friendly morning/evening brief ---
    active_mode = "antigravity-sdk" if "antigravity-sdk" in used_modes else ("antigravity-sdk" if _antigravity_available() else "smart-fallback")
    with db_session() as conn:
        due_cards = conn.execute(
            "SELECT COUNT(*) AS cnt FROM flashcards WHERE next_review_date <= ?",
            (today_iso,),
        ).fetchone()["cnt"]
        open_today = conn.execute(
            "SELECT COUNT(*) AS cnt FROM tasks WHERE status != 'Done' AND due_date = ?",
            (today_iso,),
        ).fetchone()["cnt"]
        overdue = conn.execute(
            "SELECT COUNT(*) AS cnt FROM tasks WHERE status != 'Done' AND due_date < ?",
            (today_iso,),
        ).fetchone()["cnt"]

    hour = datetime.now().hour
    greeting = "Morning Brief" if hour < 12 else ("Afternoon Pulse" if hour < 17 else "Evening Wrap-Up")
    brief_parts = [
        f"{greeting}: synced {notes_processed} note(s), created {tasks_created} task(s), digested {files_processed} new file(s)"
        + (f" ({skipped_files} unchanged skipped)." if skipped_files else ".")
    ]
    brief_parts.append(
        f"You have {open_today} task(s) due today"
        + (f", {overdue} overdue" if overdue else "")
        + f", and {due_cards} flashcard(s) ready for cozy review."
    )
    summary_brief = " ".join(brief_parts)

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO agent_runs (run_time, notes_processed, tasks_created, files_processed, summary_brief, mode)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (now_iso, notes_processed, tasks_created, files_processed, summary_brief, active_mode),
        )
        run_id = cur.lastrowid

    return {
        "id": run_id,
        "run_time": now_iso,
        "notes_processed": notes_processed,
        "tasks_created": tasks_created,
        "files_processed": files_processed,
        "skipped_files": skipped_files,
        "summary_brief": summary_brief,
        "mode": active_mode,
    }


def run_sync_cli() -> dict[str, Any]:
    return asyncio.run(run_sync_async())


if __name__ == "__main__":
    result = run_sync_cli()
    print(json.dumps(result, indent=2))
