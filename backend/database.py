"""SQLite database layer for NotesPulse OS.

Uses Python's built-in `sqlite3` with WAL mode and enforced foreign keys
for zero-setup local-first persistence.
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from typing import Iterator

from backend.config import DB_PATH

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS daily_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note_date TEXT NOT NULL UNIQUE,
    raw_content TEXT NOT NULL DEFAULT '',
    ai_summary TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    related_note_ids TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    due_date TEXT,
    priority TEXT NOT NULL DEFAULT 'Medium'
        CHECK (priority IN ('High', 'Medium', 'Low')),
    status TEXT NOT NULL DEFAULT 'Todo'
        CHECK (status IN ('Todo', 'In Progress', 'Done')),
    source_note_id INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (source_note_id) REFERENCES daily_notes(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    file_hash TEXT NOT NULL UNIQUE,
    subject TEXT NOT NULL DEFAULT 'General',
    summary TEXT NOT NULL DEFAULT '',
    key_formulas TEXT NOT NULL DEFAULT '[]',
    processed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flashcards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    interval_days INTEGER NOT NULL DEFAULT 0,
    next_review_date TEXT NOT NULL,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    tech_stack TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    pitch TEXT NOT NULL DEFAULT '',
    repo_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Paused', 'Completed', 'Archived')),
    last_checkpoint TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS career_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_name TEXT NOT NULL,
    role_or_track TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'Saved'
        CHECK (stage IN ('Saved', 'Applied', 'Interview', 'Offer', 'Rejected')),
    deadline TEXT,
    url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    linked_project_id INTEGER,
    FOREIGN KEY (linked_project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_time TEXT NOT NULL,
    notes_processed INTEGER NOT NULL DEFAULT 0,
    tasks_created INTEGER NOT NULL DEFAULT 0,
    files_processed INTEGER NOT NULL DEFAULT 0,
    summary_brief TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'smart-fallback'
);

CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    space TEXT NOT NULL DEFAULT 'system',
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_flashcards_review ON flashcards(next_review_date);
CREATE INDEX IF NOT EXISTS idx_daily_notes_date ON daily_notes(note_date);
CREATE INDEX IF NOT EXISTS idx_career_deadline ON career_items(deadline);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
"""


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)
