"""FastAPI backend for NotesPulse OS.

Serves all REST endpoints for the 6 connected spaces, file uploads into
`./inbox_files/`, background Antigravity sync runs, and the single-page
frontend directly from `/` so the app runs with one command.
"""

from __future__ import annotations

import asyncio
import html
import json
import re
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backend.agent_worker import get_worker_status, run_sync_async
from backend.config import ALLOWED_UPLOAD_EXTENSIONS, FRONTEND_DIR, INBOX_DIR
from backend.database import db_session, init_db
from backend.live_events import (
    capture_event,
    inbox_watcher_loop,
    list_activity,
    log_activity,
    set_event_loop,
    subscribe,
    unsubscribe,
)
from backend.schemas import (
    CareerItemCreate,
    CareerItemUpdate,
    DailyNoteUpsert,
    EventCaptureCreate,
    FlashcardCreate,
    FlashcardReview,
    ProjectCreate,
    ProjectUpdate,
    TaskCreate,
    TaskUpdate,
)


_shutdown_event: asyncio.Event | None = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    global _shutdown_event
    init_db()
    _shutdown_event = asyncio.Event()
    set_event_loop(asyncio.get_running_loop())
    watcher_task = asyncio.create_task(inbox_watcher_loop(interval_seconds=5))
    try:
        yield
    finally:
        if _shutdown_event:
            _shutdown_event.set()
        watcher_task.cancel()
        try:
            await watcher_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="NotesPulse OS API",
    version="1.0.0",
    description="Calm, local-first Student, Task, Study & Career Operating System.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _row_to_note(row: Any) -> dict[str, Any]:
    d = dict(row)
    try:
        d["related_note_ids"] = json.loads(d.get("related_note_ids") or "[]")
    except json.JSONDecodeError:
        d["related_note_ids"] = []
    return d


def _row_to_doc(row: Any) -> dict[str, Any]:
    d = dict(row)
    try:
        d["key_formulas"] = json.loads(d.get("key_formulas") or "[]")
    except json.JSONDecodeError:
        d["key_formulas"] = []
    return d


def _row_to_project(row: Any) -> dict[str, Any]:
    d = dict(row)
    try:
        d["last_checkpoint"] = json.loads(d.get("last_checkpoint") or "{}")
    except json.JSONDecodeError:
        d["last_checkpoint"] = {}
    return d


def _safe_filename(name: str) -> str:
    clean = Path(name).name
    clean = re.sub(r"[^a-zA-Z0-9._-]+", "_", clean).strip("._")
    return clean or f"upload_{datetime.now().strftime('%Y%m%d_%H%M%S')}.txt"


# ---------------------------------------------------------------------------
# Health & Dashboard Summary
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "worker": get_worker_status()}


@app.get("/api/dashboard")
def get_dashboard() -> dict[str, Any]:
    today = date.today()
    today_iso = today.isoformat()
    next_7_iso = (today + timedelta(days=7)).isoformat()

    with db_session() as conn:
        # Top 3 must-do tasks for today (High > Medium > Low, In Progress > Todo)
        top_tasks = [
            dict(r)
            for r in conn.execute(
                """
                SELECT t.*, n.note_date AS source_note_date
                FROM tasks t
                LEFT JOIN daily_notes n ON n.id = t.source_note_id
                WHERE t.status != 'Done' AND (t.due_date = ? OR t.due_date IS NULL)
                ORDER BY
                    CASE t.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END,
                    CASE t.status WHEN 'In Progress' THEN 0 ELSE 1 END,
                    t.id DESC
                LIMIT 3
                """,
                (today_iso,),
            ).fetchall()
        ]
        # Upcoming deadlines (next 7 days tasks + career deadlines)
        upcoming_tasks = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, title, category, due_date, priority, status, 'task' AS kind
                FROM tasks
                WHERE status != 'Done' AND due_date > ? AND due_date <= ?
                ORDER BY due_date ASC, id DESC
                LIMIT 8
                """,
                (today_iso, next_7_iso),
            ).fetchall()
        ]
        upcoming_career = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, org_name || ' — ' || role_or_track AS title, stage AS category,
                       deadline AS due_date, 'High' AS priority, stage AS status, 'career' AS kind
                FROM career_items
                WHERE deadline >= ? AND deadline <= ? AND stage NOT IN ('Rejected', 'Offer')
                ORDER BY deadline ASC
                LIMIT 5
                """,
                (today_iso, next_7_iso),
            ).fetchall()
        ]
        deadlines = sorted(upcoming_tasks + upcoming_career, key=lambda x: x["due_date"] or "")[:7]

        today_note_row = conn.execute(
            "SELECT * FROM daily_notes WHERE note_date = ?", (today_iso,)
        ).fetchone()
        today_note = _row_to_note(today_note_row) if today_note_row else None

        due_flashcards = conn.execute(
            "SELECT COUNT(*) AS cnt FROM flashcards WHERE next_review_date <= ?",
            (today_iso,),
        ).fetchone()["cnt"]
        overdue_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM tasks WHERE status != 'Done' AND due_date < ?",
            (today_iso,),
        ).fetchone()["cnt"]
        completed_today = conn.execute(
            "SELECT COUNT(*) AS cnt FROM tasks WHERE status = 'Done' AND due_date = ?",
            (today_iso,),
        ).fetchone()["cnt"]
        total_today = conn.execute(
            "SELECT COUNT(*) AS cnt FROM tasks WHERE due_date = ?",
            (today_iso,),
        ).fetchone()["cnt"]
        active_projects = conn.execute(
            "SELECT COUNT(*) AS cnt FROM projects WHERE status = 'Active'"
        ).fetchone()["cnt"]
        active_apps = conn.execute(
            "SELECT COUNT(*) AS cnt FROM career_items WHERE stage IN ('Applied', 'Interview')"
        ).fetchone()["cnt"]
        last_run_row = conn.execute(
            "SELECT * FROM agent_runs ORDER BY id DESC LIMIT 1"
        ).fetchone()
        last_run = dict(last_run_row) if last_run_row else None

    return {
        "today": today_iso,
        "top_tasks": top_tasks,
        "upcoming_deadlines": deadlines,
        "today_note": today_note,
        "stats": {
            "due_flashcards": due_flashcards,
            "overdue_tasks": overdue_count,
            "completed_today": completed_today,
            "total_today": total_today,
            "active_projects": active_projects,
            "active_applications": active_apps,
        },
        "recent_activity": list_activity(12),
        "last_agent_run": last_run,
        "worker": get_worker_status(),
    }


# ---------------------------------------------------------------------------
# Space 2: Daily Notes & Quick Inbox
# ---------------------------------------------------------------------------
@app.get("/api/notes")
def list_notes(q: Optional[str] = Query(default=None)) -> list[dict[str, Any]]:
    with db_session() as conn:
        if q and q.strip():
            like = f"%{q.strip()}%"
            rows = conn.execute(
                """
                SELECT * FROM daily_notes
                WHERE raw_content LIKE ? OR ai_summary LIKE ? OR tags LIKE ? OR note_date LIKE ?
                ORDER BY note_date DESC
                """,
                (like, like, like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM daily_notes ORDER BY note_date DESC"
            ).fetchall()
    return [_row_to_note(r) for r in rows]


@app.get("/api/notes/{note_date}")
def get_note_by_date(note_date: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM daily_notes WHERE note_date = ?", (note_date,)
        ).fetchone()
        if not row:
            return {
                "id": None,
                "note_date": note_date,
                "raw_content": "",
                "ai_summary": "",
                "tags": "",
                "related_note_ids": [],
                "updated_at": None,
                "related_notes": [],
                "linked_tasks": [],
            }
        note = _row_to_note(row)
        related_notes = []
        if note["related_note_ids"]:
            placeholders = ",".join("?" for _ in note["related_note_ids"])
            rel_rows = conn.execute(
                f"SELECT id, note_date, ai_summary, tags FROM daily_notes WHERE id IN ({placeholders}) ORDER BY note_date DESC",
                tuple(note["related_note_ids"]),
            ).fetchall()
            related_notes = [dict(r) for r in rel_rows]
        linked_tasks = [
            dict(r)
            for r in conn.execute(
                "SELECT id, title, due_date, priority, status FROM tasks WHERE source_note_id = ? ORDER BY id DESC",
                (note["id"],),
            ).fetchall()
        ]
        note["related_notes"] = related_notes
        note["linked_tasks"] = linked_tasks
        return note


@app.put("/api/notes/{note_date}")
def upsert_note(note_date: str, payload: DailyNoteUpsert) -> dict[str, Any]:
    now_iso = datetime.now().isoformat(timespec="seconds")
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM daily_notes WHERE note_date = ?", (note_date,)
        ).fetchone()
        if existing:
            tags = payload.tags if payload.tags is not None else existing["tags"]
            ai_summary = payload.ai_summary if payload.ai_summary is not None else existing["ai_summary"]
            conn.execute(
                """
                UPDATE daily_notes
                SET raw_content = ?, tags = ?, ai_summary = ?, updated_at = ?
                WHERE note_date = ?
                """,
                (payload.raw_content, tags, ai_summary, now_iso, note_date),
            )
        else:
            conn.execute(
                """
                INSERT INTO daily_notes (note_date, raw_content, ai_summary, tags, related_note_ids, updated_at)
                VALUES (?, ?, ?, ?, '[]', ?)
                """,
                (note_date, payload.raw_content, payload.ai_summary or "", payload.tags or "", now_iso),
            )
    return get_note_by_date(note_date)


# ---------------------------------------------------------------------------
# Space 3: Smart Task & Deadline Hub
# ---------------------------------------------------------------------------
@app.get("/api/tasks")
def list_tasks(
    view: str = Query(default="all", pattern="^(all|today|upcoming|overdue|completed)$"),
    q: Optional[str] = Query(default=None),
) -> list[dict[str, Any]]:
    today_iso = date.today().isoformat()
    clauses: list[str] = []
    params: list[Any] = []

    if view == "today":
        clauses.append("t.status != 'Done' AND t.due_date = ?")
        params.append(today_iso)
    elif view == "upcoming":
        clauses.append("t.status != 'Done' AND (t.due_date > ? OR t.due_date IS NULL)")
        params.append(today_iso)
    elif view == "overdue":
        clauses.append("t.status != 'Done' AND t.due_date < ?")
        params.append(today_iso)
    elif view == "completed":
        clauses.append("t.status = 'Done'")

    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(t.title LIKE ? OR t.category LIKE ?)")
        params.extend([like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT t.*, n.note_date AS source_note_date
        FROM tasks t
        LEFT JOIN daily_notes n ON n.id = t.source_note_id
        {where_sql}
        ORDER BY
            CASE WHEN t.status = 'Done' THEN 1 ELSE 0 END,
            CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END,
            t.due_date ASC,
            CASE t.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END,
            t.id DESC
    """
    with db_session() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/tasks", status_code=201)
def create_task(payload: TaskCreate) -> dict[str, Any]:
    now_iso = datetime.now().isoformat(timespec="seconds")
    due = payload.due_date if payload.due_date not in ("", None) else date.today().isoformat()
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO tasks (title, category, due_date, priority, status, source_note_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.title.strip(),
                payload.category.strip() or "General",
                due,
                payload.priority,
                payload.status,
                payload.source_note_id,
                now_iso,
            ),
        )
        row = conn.execute(
            """
            SELECT t.*, n.note_date AS source_note_date
            FROM tasks t LEFT JOIN daily_notes n ON n.id = t.source_note_id
            WHERE t.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
    task_dict = dict(row)
    log_activity("task_created", "tasks", f"Added task: {task_dict['title']}", f"{task_dict['category']} · {task_dict['priority']}")
    return task_dict


@app.patch("/api/tasks/{task_id}")
def update_task(task_id: int, payload: TaskUpdate) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    cols = ", ".join(f"{k} = ?" for k in updates.keys())
    vals = list(updates.values()) + [task_id]
    with db_session() as conn:
        res = conn.execute(f"UPDATE tasks SET {cols} WHERE id = ?", vals)
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Task not found.")
        row = conn.execute(
            """
            SELECT t.*, n.note_date AS source_note_date
            FROM tasks t LEFT JOIN daily_notes n ON n.id = t.source_note_id
            WHERE t.id = ?
            """,
            (task_id,),
        ).fetchone()
    task_dict = dict(row)
    if updates.get("status") == "Done":
        log_activity("task_done", "tasks", f"Completed: {task_dict['title']}", task_dict["category"])
    return task_dict


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int) -> dict[str, bool]:
    with db_session() as conn:
        res = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Task not found.")
    return {"deleted": True}


@app.post("/api/tasks/rollover")
def rollover_tasks() -> dict[str, Any]:
    """One-click rollover for unfinished tasks from yesterday (and earlier)."""
    today_iso = date.today().isoformat()
    with db_session() as conn:
        res = conn.execute(
            "UPDATE tasks SET due_date = ? WHERE status != 'Done' AND due_date < ?",
            (today_iso, today_iso),
        )
        moved = res.rowcount
    if moved:
        log_activity("tasks_rollover", "tasks", f"Rolled over {moved} overdue task(s)", f"Moved to {today_iso}")
    return {"moved_count": moved, "new_due_date": today_iso}


# ---------------------------------------------------------------------------
# Space 4: Study & Exam Engine (Documents + Flashcards)
# ---------------------------------------------------------------------------
@app.get("/api/documents")
def list_documents() -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT d.*,
                (SELECT COUNT(*) FROM flashcards f WHERE f.document_id = d.id) AS card_count,
                (SELECT COUNT(*) FROM flashcards f WHERE f.document_id = d.id AND f.next_review_date <= ?) AS due_count
            FROM documents d
            ORDER BY d.processed_at DESC
            """,
            (date.today().isoformat(),),
        ).fetchall()
    return [_row_to_doc(r) for r in rows]


@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: int) -> dict[str, bool]:
    with db_session() as conn:
        res = conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Document not found.")
    return {"deleted": True}


@app.get("/api/inbox-files")
def list_inbox_files() -> list[dict[str, Any]]:
    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for p in sorted(INBOX_DIR.iterdir()):
        if p.is_file() and not p.name.startswith("."):
            stat = p.stat()
            items.append({
                "filename": p.name,
                "size_bytes": stat.st_size,
                "modified_at": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
            })
    return items


@app.post("/api/documents/upload")
async def upload_study_file(file: UploadFile = File(...), auto_sync: bool = Query(default=True)) -> dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")
    safe_name = _safe_filename(file.filename)
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTENSIONS))}",
        )
    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 20 MB).")

    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    dest = INBOX_DIR / safe_name
    dest.write_bytes(data)

    sync_result = await run_sync_async() if auto_sync else None
    log_activity("file_uploaded", "study", f"Uploaded: {safe_name}", f"{len(data)} bytes saved to inbox_files/")
    return {"filename": safe_name, "saved_to": str(dest), "sync_result": sync_result}


@app.get("/api/flashcards")
def list_flashcards(
    due_only: bool = Query(default=False),
    document_id: Optional[int] = Query(default=None),
) -> list[dict[str, Any]]:
    today_iso = date.today().isoformat()
    clauses: list[str] = []
    params: list[Any] = []
    if due_only:
        clauses.append("f.next_review_date <= ?")
        params.append(today_iso)
    if document_id is not None:
        clauses.append("f.document_id = ?")
        params.append(document_id)
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT f.*, d.filename, d.subject
            FROM flashcards f
            JOIN documents d ON d.id = f.document_id
            {where_sql}
            ORDER BY f.next_review_date ASC, f.id ASC
            """,
            tuple(params),
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/flashcards", status_code=201)
def create_flashcard(payload: FlashcardCreate) -> dict[str, Any]:
    today_iso = date.today().isoformat()
    with db_session() as conn:
        doc = conn.execute("SELECT id FROM documents WHERE id = ?", (payload.document_id,)).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        cur = conn.execute(
            """
            INSERT INTO flashcards (document_id, question, answer, ease_factor, interval_days, next_review_date)
            VALUES (?, ?, ?, 2.5, 0, ?)
            """,
            (payload.document_id, payload.question.strip(), payload.answer.strip(), today_iso),
        )
        row = conn.execute(
            "SELECT f.*, d.filename, d.subject FROM flashcards f JOIN documents d ON d.id = f.document_id WHERE f.id = ?",
            (cur.lastrowid,),
        ).fetchone()
    return dict(row)


@app.post("/api/flashcards/{card_id}/review")
def review_flashcard(card_id: int, payload: FlashcardReview) -> dict[str, Any]:
    """Simplified SM-2 spaced repetition: Again, Good, Easy."""
    with db_session() as conn:
        row = conn.execute("SELECT * FROM flashcards WHERE id = ?", (card_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Flashcard not found.")
        ef = float(row["ease_factor"])
        interval = int(row["interval_days"])

        if payload.rating == "Again":
            new_interval = 0
            new_ef = max(1.3, round(ef - 0.2, 2))
            next_due = date.today().isoformat()
        elif payload.rating == "Good":
            if interval == 0:
                new_interval = 1
            elif interval == 1:
                new_interval = 4
            else:
                new_interval = max(2, round(interval * ef))
            new_ef = round(ef, 2)
            next_due = (date.today() + timedelta(days=new_interval)).isoformat()
        else:  # Easy
            if interval == 0:
                new_interval = 4
            else:
                new_interval = max(5, round(interval * (ef + 0.35)))
            new_ef = min(3.2, round(ef + 0.15, 2))
            next_due = (date.today() + timedelta(days=new_interval)).isoformat()

        conn.execute(
            """
            UPDATE flashcards
            SET ease_factor = ?, interval_days = ?, next_review_date = ?
            WHERE id = ?
            """,
            (new_ef, new_interval, next_due, card_id),
        )
        updated = conn.execute(
            "SELECT f.*, d.filename, d.subject FROM flashcards f JOIN documents d ON d.id = f.document_id WHERE f.id = ?",
            (card_id,),
        ).fetchone()
    card_dict = dict(updated)
    log_activity("card_reviewed", "study", f"Reviewed flashcard ({payload.rating})", card_dict["subject"])
    return card_dict


@app.delete("/api/flashcards/{card_id}")
def delete_flashcard(card_id: int) -> dict[str, bool]:
    with db_session() as conn:
        res = conn.execute("DELETE FROM flashcards WHERE id = ?", (card_id,))
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Flashcard not found.")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Space 5: Career & Internship Tracker
# ---------------------------------------------------------------------------
@app.get("/api/career")
def list_career(stage: Optional[str] = Query(default=None)) -> list[dict[str, Any]]:
    with db_session() as conn:
        if stage and stage != "All":
            rows = conn.execute(
                """
                SELECT c.*, p.title AS linked_project_title, p.tech_stack AS linked_project_stack
                FROM career_items c
                LEFT JOIN projects p ON p.id = c.linked_project_id
                WHERE c.stage = ?
                ORDER BY CASE WHEN c.deadline IS NULL OR c.deadline = '' THEN 1 ELSE 0 END, c.deadline ASC, c.id DESC
                """,
                (stage,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT c.*, p.title AS linked_project_title, p.tech_stack AS linked_project_stack
                FROM career_items c
                LEFT JOIN projects p ON p.id = c.linked_project_id
                ORDER BY CASE WHEN c.deadline IS NULL OR c.deadline = '' THEN 1 ELSE 0 END, c.deadline ASC, c.id DESC
                """
            ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/career", status_code=201)
def create_career_item(payload: CareerItemCreate) -> dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO career_items (org_name, role_or_track, stage, deadline, url, notes, linked_project_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.org_name.strip(),
                payload.role_or_track.strip(),
                payload.stage,
                payload.deadline or None,
                payload.url.strip(),
                payload.notes.strip(),
                payload.linked_project_id,
            ),
        )
        row = conn.execute(
            """
            SELECT c.*, p.title AS linked_project_title, p.tech_stack AS linked_project_stack
            FROM career_items c LEFT JOIN projects p ON p.id = c.linked_project_id
            WHERE c.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
    item_dict = dict(row)
    log_activity("career_added", "career", f"Tracked: {item_dict['org_name']} — {item_dict['role_or_track']}", f"Stage: {item_dict['stage']}", item_dict.get("url", ""))
    return item_dict


@app.patch("/api/career/{item_id}")
def update_career_item(item_id: int, payload: CareerItemUpdate) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    if "deadline" in updates and updates["deadline"] == "":
        updates["deadline"] = None
    cols = ", ".join(f"{k} = ?" for k in updates.keys())
    vals = list(updates.values()) + [item_id]
    with db_session() as conn:
        res = conn.execute(f"UPDATE career_items SET {cols} WHERE id = ?", vals)
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Career entry not found.")
        row = conn.execute(
            """
            SELECT c.*, p.title AS linked_project_title, p.tech_stack AS linked_project_stack
            FROM career_items c LEFT JOIN projects p ON p.id = c.linked_project_id
            WHERE c.id = ?
            """,
            (item_id,),
        ).fetchone()
    item_dict = dict(row)
    if "stage" in updates:
        log_activity("career_stage", "career", f"{item_dict['org_name']} → {item_dict['stage']}", item_dict["role_or_track"], item_dict.get("url", ""))
    return item_dict


@app.delete("/api/career/{item_id}")
def delete_career_item(item_id: int) -> dict[str, bool]:
    with db_session() as conn:
        res = conn.execute("DELETE FROM career_items WHERE id = ?", (item_id,))
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Career entry not found.")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Space 6: Project & Hackathon Vault + Focus Wrap-Up
# ---------------------------------------------------------------------------
@app.get("/api/projects")
def list_projects() -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT p.*,
                (SELECT COUNT(*) FROM career_items c WHERE c.linked_project_id = p.id) AS linked_career_count
            FROM projects p
            ORDER BY CASE p.status WHEN 'Active' THEN 0 WHEN 'Paused' THEN 1 WHEN 'Completed' THEN 2 ELSE 3 END, p.id DESC
            """
        ).fetchall()
    return [_row_to_project(r) for r in rows]


@app.post("/api/projects", status_code=201)
def create_project(payload: ProjectCreate) -> dict[str, Any]:
    cp = payload.last_checkpoint.model_dump() if payload.last_checkpoint else {}
    if cp:
        cp["saved_at"] = cp.get("saved_at") or datetime.now().isoformat(timespec="seconds")
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO projects (title, tech_stack, summary, pitch, repo_url, status, last_checkpoint)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.title.strip(),
                payload.tech_stack.strip(),
                payload.summary.strip(),
                payload.pitch.strip(),
                payload.repo_url.strip(),
                payload.status,
                json.dumps(cp),
            ),
        )
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _row_to_project(row)


@app.patch("/api/projects/{project_id}")
def update_project(project_id: int, payload: ProjectUpdate) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    if "last_checkpoint" in updates:
        cp = updates["last_checkpoint"] or {}
        if isinstance(cp, dict):
            cp["saved_at"] = datetime.now().isoformat(timespec="seconds")
        updates["last_checkpoint"] = json.dumps(cp)
    cols = ", ".join(f"{k} = ?" for k in updates.keys())
    vals = list(updates.values()) + [project_id]
    with db_session() as conn:
        res = conn.execute(f"UPDATE projects SET {cols} WHERE id = ?", vals)
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found.")
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    proj = _row_to_project(row)
    if "last_checkpoint" in updates:
        log_activity("checkpoint_saved", "projects", f"Saved checkpoint: {proj['title']}", (proj.get("last_checkpoint") or {}).get("next_step", ""))
    return proj


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int) -> dict[str, bool]:
    with db_session() as conn:
        res = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found.")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Background Agent Sync & Logs
# ---------------------------------------------------------------------------
@app.post("/api/agent/sync")
async def trigger_agent_sync() -> dict[str, Any]:
    res = await run_sync_async()
    log_activity("agent_sync", "system", f"Background sync ({res['mode']})", res["summary_brief"])
    return res


@app.get("/api/agent/runs")
def list_agent_runs(limit: int = Query(default=10, ge=1, le=50)) -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM agent_runs ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


# ---------------------------------------------------------------------------
# Live Activity Stream, Universal Event Capture & Web Clipper Popup
# ---------------------------------------------------------------------------
@app.get("/api/activity")
def get_activity(limit: int = Query(default=30, ge=1, le=100)) -> list[dict[str, Any]]:
    return list_activity(limit)


@app.get("/api/stream")
async def stream_activity(request: Request) -> StreamingResponse:
    async def event_gen():
        q = subscribe()
        try:
            yield f"data: {json.dumps({'event_type': 'connected', 'title': 'Live stream connected'})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                if _shutdown_event and _shutdown_event.is_set():
                    break
                try:
                    event = await asyncio.wait_for(q.get(), timeout=2.0)
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            unsubscribe(q)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/events/capture", status_code=201)
def capture_universal_event(payload: EventCaptureCreate) -> dict[str, Any]:
    return capture_event(
        raw_text=payload.raw_text,
        kind=payload.kind,
        url=payload.url,
        deadline=payload.deadline,
        stage=payload.stage,
        org_name=payload.org_name,
        role_or_track=payload.role_or_track,
        linked_project_id=payload.linked_project_id,
    )


@app.get("/clip", response_class=HTMLResponse, include_in_schema=False)
def clip_popup(
    title: str = Query(default=""),
    url: str = Query(default=""),
    text: str = Query(default=""),
) -> HTMLResponse:
    """Cute lightweight popup for the one-click browser bookmarklet clipper."""
    prefill = html.escape((text or title or "").strip())
    safe_url = html.escape(url.strip())
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Save to NotesPulse OS</title>
<style>
  body {{
    margin: 0; padding: 18px;
    font-family: "Nunito", ui-rounded, -apple-system, sans-serif;
    background: #171323; color: #f5f0ff;
  }}
  .card {{
    background: #211c32; border: 1px solid rgba(196,181,253,.28);
    border-radius: 18px; padding: 18px; box-shadow: 0 12px 28px rgba(0,0,0,.35);
  }}
  h2 {{ margin: 0 0 4px; font-size: 1.15rem; }}
  p {{ margin: 0 0 14px; font-size: .82rem; color: #b6abcf; }}
  label {{ display:block; font-size:.72rem; font-weight:800; color:#c4b5fd; margin:10px 0 4px; text-transform:uppercase; }}
  input, select, textarea {{
    width:100%; box-sizing:border-box; padding:9px 11px; border-radius:11px;
    border:1px solid rgba(196,181,253,.22); background:#141020; color:#f5f0ff;
    font-family:inherit; font-size:.9rem; outline:none;
  }}
  .row {{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }}
  button {{
    margin-top:14px; width:100%; padding:11px; border:none; border-radius:12px;
    background:linear-gradient(135deg,#c4b5fd,#f9a8d4,#fde68a); color:#241935;
    font-family:inherit; font-weight:800; font-size:.95rem; cursor:pointer;
  }}
  #msg {{ margin-top:10px; font-size:.86rem; text-align:center; color:#86efac; font-weight:700; }}
</style>
</head>
<body>
  <div class="card">
    <h2>🌸 Save to NotesPulse OS</h2>
    <p>One-click register from any website straight into your live tracker</p>
    <form id="f">
      <label>Event / Registration Details</label>
      <textarea name="raw_text" rows="2" required>{prefill}</textarea>
      <label>Page URL</label>
      <input type="url" name="url" value="{safe_url}" placeholder="https://..." />
      <div class="row">
        <div>
          <label>Save As</label>
          <select name="kind">
            <option value="auto">Auto-detect</option>
            <option value="career" selected>Career / Event</option>
            <option value="task">Task / Reminder</option>
            <option value="note">Daily Note</option>
          </select>
        </div>
        <div>
          <label>Deadline (Optional)</label>
          <input type="date" name="deadline" />
        </div>
      </div>
      <div class="row">
        <div>
          <label>Stage</label>
          <select name="stage">
            <option value="Applied" selected>Registered / Applied</option>
            <option value="Saved">Saved</option>
            <option value="Interview">Interview / OA</option>
            <option value="Offer">Accepted / Offer</option>
          </select>
        </div>
        <div>
          <label>Org (Optional)</label>
          <input type="text" name="org_name" placeholder="Auto from text" />
        </div>
      </div>
      <button type="submit">✦ Save &amp; Sync Live</button>
    </form>
    <div id="msg"></div>
  </div>
  <script>
    document.getElementById("f").addEventListener("submit", async (e) => {{
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = {{
        raw_text: fd.get("raw_text"),
        url: fd.get("url") || "",
        kind: fd.get("kind"),
        deadline: fd.get("deadline") || null,
        stage: fd.get("stage"),
        org_name: fd.get("org_name") || null
      }};
      const r = await fetch("/api/events/capture", {{
        method: "POST",
        headers: {{ "Content-Type": "application/json" }},
        body: JSON.stringify(body)
      }});
      const d = await r.json();
      document.getElementById("msg").textContent = r.ok ? ("✨ " + d.summary) : ("Oops: " + (d.detail || "error"));
      if (r.ok) setTimeout(() => window.close(), 1100);
    }});
  </script>
</body>
</html>"""
    return HTMLResponse(page)


# ---------------------------------------------------------------------------
# Frontend Static SPA Serving
# ---------------------------------------------------------------------------
if FRONTEND_DIR.exists():
    app.mount("/css", StaticFiles(directory=str(FRONTEND_DIR / "css")), name="css")
    app.mount("/js", StaticFiles(directory=str(FRONTEND_DIR / "js")), name="js")


@app.get("/", include_in_schema=False)
def serve_index() -> FileResponse:
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend index.html not found.")
    return FileResponse(str(index_file))
