"""Live activity stream, auto folder watcher, and universal event capture for NotesPulse OS."""

from __future__ import annotations

import asyncio
import json
import re
from datetime import date, datetime
from typing import Any

from backend.agent_worker import _parse_relative_date, compute_sha256, run_sync_async
from backend.config import ALLOWED_UPLOAD_EXTENSIONS, INBOX_DIR
from backend.database import db_session

# Connected SSE subscriber queues
_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
_main_loop: asyncio.AbstractEventLoop | None = None

CAREER_KEYWORDS = (
    "registered", "register", "registration", "applied", "apply", "internship",
    "intern", "hackathon", "contest", "competition", "bootcamp", "fellowship",
    "webinar", "workshop", "summit", "conference", "certification", "exam",
    "interview", "shortlisted", "offer", "accepted", "rsvp", "ticket", "event",
    "unstop", "devpost", "devfolio", "luma", "lu.ma", "eventbrite", "meetup",
    "linkedin", "mlh", "coursera", "udemy", "kaggle", "leetcode",
)

TASK_KEYWORDS = (
    "submit", "finish", "complete", "reminder", "todo", "homework",
    "assignment", "lab", "quiz", "buy", "email", "send", "review",
    "prepare", "build", "fix", "push", "deadline", "due",
)


def set_event_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _main_loop
    _main_loop = loop


def subscribe() -> asyncio.Queue[dict[str, Any]]:
    q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
    _subscribers.add(q)
    return q


def unsubscribe(q: asyncio.Queue[dict[str, Any]]) -> None:
    _subscribers.discard(q)


def _broadcast_event(payload: dict[str, Any]) -> None:
    if not _subscribers:
        return
    for q in list(_subscribers):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            pass


def log_activity(
    event_type: str,
    space: str,
    title: str,
    detail: str = "",
    url: str = "",
) -> dict[str, Any]:
    now_iso = datetime.now().isoformat(timespec="seconds")
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO activity_log (event_type, space, title, detail, url, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (event_type, space, title[:220], detail[:400], url[:500], now_iso),
        )
        entry = {
            "id": cur.lastrowid,
            "event_type": event_type,
            "space": space,
            "title": title[:220],
            "detail": detail[:400],
            "url": url[:500],
            "created_at": now_iso,
        }
    if _main_loop and not _main_loop.is_closed():
        _main_loop.call_soon_threadsafe(_broadcast_event, entry)
    else:
        _broadcast_event(entry)
    return entry


def list_activity(limit: int = 30) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM activity_log ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def _extract_first_url(text: str) -> str:
    m = re.search(r"https?://[^\s<>\"')]+", text)
    return m.group(0).rstrip(".,;)") if m else ""


def _parse_registration_details(raw_text: str, explicit_url: str = "") -> dict[str, Any]:
    text = raw_text.strip()
    url = explicit_url.strip() or _extract_first_url(text)
    clean_text = re.sub(r"https?://[^\s<>\"')]+", "", text).strip()
    clean_text = re.sub(r"\s+", " ", clean_text)
    low = f"{clean_text} {url}".lower()

    # Classify kind
    if any(k in low for k in CAREER_KEYWORDS):
        kind = "career"
    elif any(k in low for k in TASK_KEYWORDS):
        kind = "task"
    else:
        kind = "career" if url else "note"

    # Parse deadline date
    deadline = ""
    m_iso = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", text)
    if m_iso:
        deadline = m_iso.group(1)
    elif re.search(r"\b(today|tonight|tomorrow|tmrw|monday|tuesday|wednesday|thursday|friday|saturday|sunday|in\s+\d+\s+days?)\b", low):
        deadline = _parse_relative_date(text, date.today())

    # Guess stage
    if any(w in low for w in ("offer", "selected", "accepted")):
        stage = "Offer"
    elif any(w in low for w in ("interview", "shortlisted", "round 2", "oa", "assessment")):
        stage = "Interview"
    elif any(w in low for w in ("rejected", "declined")):
        stage = "Rejected"
    elif any(w in low for w in ("save", "bookmark", "maybe", "later")):
        stage = "Saved"
    else:
        stage = "Applied"

    # Guess Org & Role / Track from patterns like:
    # "Registered for TreeHacks 2027 - AI Track"
    # "Stripe | Software Engineer Intern"
    # "Google STEP Intern"
    stripped = re.sub(
        r"^(?:just\s+)?(?:i\s+)?(?:registered|signed up|applied|rsvp'?d|joined|enrolled)\s+(?:for|to|at|in|on)\s+",
        "",
        clean_text,
        flags=re.I,
    ).strip()
    # Remove trailing "deadline ..." or "due ..." phrase for cleaner title
    title_core = re.sub(
        r"\s+(?:deadline|due|by|on)\s+\d{4}-\d{2}-\d{2}\b.*$",
        "",
        stripped,
        flags=re.I,
    ).strip()
    title_core = title_core[:140] or clean_text[:140] or "New Registered Event"

    parts = re.split(r"\s+[—–|\-:]\s+", title_core, maxsplit=1)
    if len(parts) == 2 and len(parts[0]) >= 2 and len(parts[1]) >= 2:
        org_name = parts[0].strip()[:120]
        role_or_track = parts[1].strip()[:140]
    else:
        org_name = title_core[:120]
        if any(w in low for w in ("hackathon", "devpost", "devfolio", "mlh", "unstop")):
            role_or_track = "Hackathon / Event Registration"
        elif any(w in low for w in ("webinar", "workshop", "summit", "conference", "luma", "lu.ma", "eventbrite")):
            role_or_track = "Event / Workshop RSVP"
        elif any(w in low for w in ("cert", "course", "coursera", "udemy")):
            role_or_track = "Course / Certification"
        elif any(w in low for w in ("intern", "job", "engineer", "swe", "role")):
            role_or_track = "Application"
        else:
            role_or_track = "Registered Event"

    return {
        "kind": kind,
        "org_name": org_name,
        "role_or_track": role_or_track,
        "title": title_core,
        "deadline": deadline or None,
        "stage": stage,
        "url": url,
    }


def capture_event(
    raw_text: str,
    kind: str = "auto",
    url: str = "",
    deadline: str | None = None,
    stage: str | None = None,
    org_name: str | None = None,
    role_or_track: str | None = None,
    linked_project_id: int | None = None,
) -> dict[str, Any]:
    parsed = _parse_registration_details(raw_text, url)
    final_kind = parsed["kind"] if kind == "auto" else kind
    final_url = url.strip() or parsed["url"]
    final_deadline = deadline if deadline else parsed["deadline"]
    now_iso = datetime.now().isoformat(timespec="seconds")
    today_iso = date.today().isoformat()

    if final_kind == "career":
        f_org = (org_name or parsed["org_name"]).strip()[:160]
        f_role = (role_or_track or parsed["role_or_track"]).strip()[:160]
        f_stage = stage or parsed["stage"]
        if f_stage not in ("Saved", "Applied", "Interview", "Offer", "Rejected"):
            f_stage = "Applied"
        with db_session() as conn:
            cur = conn.execute(
                """
                INSERT INTO career_items (org_name, role_or_track, stage, deadline, url, notes, linked_project_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (f_org, f_role, f_stage, final_deadline, final_url, raw_text.strip()[:500], linked_project_id),
            )
            item_id = cur.lastrowid

            # Also auto-create a reminder task when a deadline is present!
            reminder_task_id = None
            if final_deadline:
                t_cur = conn.execute(
                    """
                    INSERT INTO tasks (title, category, due_date, priority, status, source_note_id, created_at)
                    VALUES (?, 'Career', ?, 'High', 'Todo', NULL, ?)
                    """,
                    (f"{f_org} — {f_role}"[:140], final_deadline, now_iso),
                )
                reminder_task_id = t_cur.lastrowid

        act = log_activity(
            "event_registered",
            "career",
            f"Registered: {f_org} ({f_role})",
            f"Stage: {f_stage}" + (f" · Due {final_deadline}" if final_deadline else ""),
            final_url,
        )
        return {
            "kind": "career",
            "id": item_id,
            "reminder_task_id": reminder_task_id,
            "summary": f"Added to Career Tracker: {f_org} — {f_role}" + (f" (plus deadline task for {final_deadline})" if reminder_task_id else ""),
            "activity": act,
        }

    if final_kind == "task":
        t_title = (org_name or parsed["title"]).strip()[:200]
        t_due = final_deadline or today_iso
        with db_session() as conn:
            cur = conn.execute(
                """
                INSERT INTO tasks (title, category, due_date, priority, status, source_note_id, created_at)
                VALUES (?, 'Event', ?, 'High', 'Todo', NULL, ?)
                """,
                (t_title, t_due, now_iso),
            )
            task_id = cur.lastrowid
        act = log_activity(
            "task_captured",
            "tasks",
            f"Captured task: {t_title}",
            f"Due {t_due}",
            final_url,
        )
        return {
            "kind": "task",
            "id": task_id,
            "summary": f"Added to Tasks (due {t_due}): {t_title}",
            "activity": act,
        }

    # Append to today's Daily Note
    line = f"- [ ] {raw_text.strip()}" + (f" ({final_url})" if final_url and final_url not in raw_text else "")
    with db_session() as conn:
        existing = conn.execute(
            "SELECT id, raw_content FROM daily_notes WHERE note_date = ?", (today_iso,)
        ).fetchone()
        if existing:
            new_content = (existing["raw_content"].rstrip() + "\n" + line).strip()
            conn.execute(
                "UPDATE daily_notes SET raw_content = ?, updated_at = ? WHERE id = ?",
                (new_content, now_iso, existing["id"]),
            )
            note_id = existing["id"]
        else:
            cur = conn.execute(
                """
                INSERT INTO daily_notes (note_date, raw_content, ai_summary, tags, related_note_ids, updated_at)
                VALUES (?, ?, '', 'Inbox', '[]', ?)
                """,
                (today_iso, line, now_iso),
            )
            note_id = cur.lastrowid
    act = log_activity(
        "note_captured",
        "notes",
        f"Saved to Daily Note ({today_iso})",
        raw_text.strip()[:160],
        final_url,
    )
    return {
        "kind": "note",
        "id": note_id,
        "summary": f"Appended to today's Daily Note ({today_iso})",
        "activity": act,
    }


async def inbox_watcher_loop(interval_seconds: int = 5) -> None:
    """Continuously watch ./inbox_files/ for newly dropped files and auto-sync."""
    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    while True:
        try:
            await asyncio.sleep(interval_seconds)
            with db_session() as conn:
                existing_hashes = {
                    r["file_hash"] for r in conn.execute("SELECT file_hash FROM documents").fetchall()
                }
            has_new = False
            for p in INBOX_DIR.iterdir():
                if not p.is_file() or p.name.startswith(".") or p.suffix.lower() not in ALLOWED_UPLOAD_EXTENSIONS:
                    continue
                if compute_sha256(p) not in existing_hashes:
                    has_new = True
                    break
            if has_new:
                res = await run_sync_async()
                if res.get("files_processed", 0) > 0:
                    log_activity(
                        "auto_digest",
                        "study",
                        f"Auto-digested {res['files_processed']} dropped file(s)",
                        res.get("summary_brief", ""),
                    )
        except asyncio.CancelledError:
            break
        except Exception:
            # Keep watcher resilient across transient errors
            await asyncio.sleep(interval_seconds)
