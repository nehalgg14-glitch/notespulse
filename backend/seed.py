"""Idempotent database seeder for NotesPulse OS.

Populates realistic student study notes, tasks, flashcards, projects,
career tracker entries, and a sample dropped file so the app feels warm
and alive on first launch.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta

from backend.config import INBOX_DIR
from backend.database import db_session

SAMPLE_STUDY_FILE_NAME = "os_cpu_scheduling_notes.md"
SAMPLE_STUDY_FILE_CONTENT = """# Operating Systems — CPU Scheduling Cheat Sheet

CPU scheduling decides which ready process gets the CPU next so the system stays responsive and fair.

## Core Formulas & Metrics
- Turnaround Time (TAT) = Completion Time - Arrival Time
- Waiting Time (WT) = Turnaround Time - Burst Time
- Response Time (RT) = First CPU Start Time - Arrival Time
- Throughput = Number of Completed Processes / Total Elapsed Time
- Effective Access Time = p * Memory Time + (1 - p) * (Page Fault Time)

## Key Concepts
- First-Come First-Served (FCFS): Non-preemptive FIFO queue; simple but suffers from the convoy effect when a long job blocks short jobs.
- Shortest Job First (SJF): Picks the process with smallest burst time; mathematically optimal for average waiting time, though burst prediction is hard.
- Round Robin (RR): Preemptive scheduling with a fixed time quantum q; great for interactive time-sharing systems.
- Convoy Effect: Performance drop when short I/O-bound processes wait behind one long CPU-bound process.
- Starvation & Aging: Low-priority processes may wait forever unless aging gradually boosts their priority over time.
- Context Switch Overhead: Time spent saving and restoring PCB registers; too small a quantum q increases overhead dramatically.
"""


def seed_if_empty() -> None:
    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    sample_path = INBOX_DIR / SAMPLE_STUDY_FILE_NAME
    if not sample_path.exists():
        sample_path.write_text(SAMPLE_STUDY_FILE_CONTENT, encoding="utf-8")

    with db_session() as conn:
        existing_notes = conn.execute("SELECT COUNT(*) AS cnt FROM daily_notes").fetchone()["cnt"]
        existing_tasks = conn.execute("SELECT COUNT(*) AS cnt FROM tasks").fetchone()["cnt"]
        existing_docs = conn.execute("SELECT COUNT(*) AS cnt FROM documents").fetchone()["cnt"]
        existing_projects = conn.execute("SELECT COUNT(*) AS cnt FROM projects").fetchone()["cnt"]

        if any((existing_notes, existing_tasks, existing_docs, existing_projects)):
            return

        now = datetime.now().isoformat(timespec="seconds")
        today = date.today()
        d_str = lambda offset: (today + timedelta(days=offset)).isoformat()

        # --- 1. Daily Notes ---
        n1_cur = conn.execute(
            """
            INSERT INTO daily_notes (note_date, raw_content, ai_summary, tags, related_note_ids, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                d_str(-2),
                (
                    "# Physics Optics & OS Lecture\n"
                    "- Reviewed thin-lens equation and interference fringes in Physics lab.\n"
                    "- OS prof emphasized Round Robin time quantum trade-offs vs context switch overhead.\n"
                    "- [ ] Re-derive Snell's law boundary cases before Friday quiz\n"
                    "- Feeling good about the midterm pace so far! #Physics #OS"
                ),
                "Covered thin-lens optics and OS Round Robin scheduling trade-offs, with one quiz prep follow-up.",
                "Physics, CS / OS",
                "[]",
                now,
            ),
        )
        n1_id = n1_cur.lastrowid

        n2_cur = conn.execute(
            """
            INSERT INTO daily_notes (note_date, raw_content, ai_summary, tags, related_note_ids, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                d_str(0),
                (
                    "# Morning Check-in & Classes\n"
                    "- Need to polish NotesPulse OS demo video and commit README before hackathon showcase.\n"
                    "- OS scheduling recap: waiting time = turnaround - burst time.\n"
                    "- [ ] Submit Physics optics lab report\n"
                    "- [ ] Solve 2 Dijkstra graph problems\n"
                    "- Coffee chat reminder with alumni mentor about summer SWE internship!\n"
                    "#CS / OS #Algorithms #Career"
                ),
                "Balanced day mixing OS scheduling revision, Physics lab submission, DSA interview prep, and summer internship outreach.",
                "CS / OS, Algorithms, Career, Physics",
                json.dumps([n1_id]),
                now,
            ),
        )
        n2_id = n2_cur.lastrowid

        # Back-link note 1 -> note 2
        conn.execute(
            "UPDATE daily_notes SET related_note_ids = ? WHERE id = ?",
            (json.dumps([n2_id]), n1_id),
        )

        # --- 2. Tasks (Today, Upcoming, Overdue, Done) ---
        sample_tasks = [
            ("Submit Physics optics lab report", "Physics", d_str(0), "High", "Todo", n2_id),
            ("Solve 2 Dijkstra graph problems", "Algorithms", d_str(0), "High", "In Progress", n2_id),
            ("Record 2-minute demo for NotesPulse OS", "Project", d_str(0), "Medium", "Todo", n2_id),
            ("Tailor resume bullets for Stripe SWE Intern", "Career", d_str(2), "High", "Todo", n2_id),
            ("Revise OS CPU scheduling flashcards", "CS / OS", d_str(1), "Medium", "Todo", n1_id),
            ("Re-derive Snell's law boundary cases", "Physics", d_str(-1), "Medium", "Todo", n1_id),
            ("Draft hackathon pitch slide deck", "Project", d_str(4), "Low", "Todo", None),
            ("Organize semester folder & backup notes", "General", d_str(-2), "Low", "Done", None),
        ]
        conn.executemany(
            """
            INSERT INTO tasks (title, category, due_date, priority, status, source_note_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [(*t, now) for t in sample_tasks],
        )

        # --- 3. Sample Document + Flashcards ---
        sample_hash = hashlib.sha256(sample_path.read_bytes()).hexdigest()
        doc_cur = conn.execute(
            """
            INSERT INTO documents (filename, file_hash, subject, summary, key_formulas, processed_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                SAMPLE_STUDY_FILE_NAME,
                sample_hash,
                "CS / OS",
                "Digest of CPU scheduling algorithms comparing FCFS, SJF, and Round Robin along with convoy effect, aging, and context-switch overhead.",
                json.dumps([
                    "Turnaround Time (TAT) = Completion Time - Arrival Time",
                    "Waiting Time (WT) = Turnaround Time - Burst Time",
                    "Response Time (RT) = First CPU Start Time - Arrival Time",
                    "Throughput = Completed Processes / Total Elapsed Time",
                ]),
                now,
            ),
        )
        doc_id = doc_cur.lastrowid

        sample_cards = [
            ("What is the formula for Turnaround Time (TAT)?", "Turnaround Time = Completion Time - Arrival Time", 2.5, 0, d_str(0)),
            ("What is the convoy effect in FCFS scheduling?", "Short I/O-bound processes get stuck waiting behind one long CPU-bound process, spiking average wait time.", 2.5, 0, d_str(0)),
            ("Which scheduling algorithm is optimal for minimizing average waiting time?", "Shortest Job First (SJF) — though predicting exact burst times in advance is difficult.", 2.5, 0, d_str(0)),
            ("How does aging prevent starvation in priority scheduling?", "It gradually boosts the priority of processes that have waited in the ready queue for a long time.", 2.6, 1, d_str(0)),
            ("What happens if Round Robin's time quantum q is too small?", "Context switch overhead dominates CPU time, hurting overall throughput.", 2.5, 2, d_str(2)),
        ]
        conn.executemany(
            """
            INSERT INTO flashcards (document_id, question, answer, ease_factor, interval_days, next_review_date)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            [(doc_id, q, a, ef, iv, due) for q, a, ef, iv, due in sample_cards],
        )

        # --- 4. Projects Vault ---
        p1_cur = conn.execute(
            """
            INSERT INTO projects (title, tech_stack, summary, pitch, repo_url, status, last_checkpoint)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "NotesPulse OS",
                "Python, FastAPI, SQLite, Vanilla JS, Antigravity SDK",
                "Local-first student operating system unifying daily markdown notes, smart tasks, spaced-repetition flashcards, and career tracking with a calm aesthetic UI.",
                "One cozy offline app that replaces four scattered student tabs and automatically turns messy class notes into real tasks and flashcards.",
                "https://github.com/you/notespulse-os",
                "Active",
                json.dumps({
                    "active_task": "Polishing keyboard shortcuts & recording hackathon demo walkthrough",
                    "blocker": "Need to export a clean sample lecture PDF for the live Study Engine test",
                    "next_step": "Drop lecture_04.pdf into inbox_files/ and click Run Background Sync",
                    "saved_at": now,
                }),
            ),
        )
        p1_id = p1_cur.lastrowid

        p2_cur = conn.execute(
            """
            INSERT INTO projects (title, tech_stack, summary, pitch, repo_url, status, last_checkpoint)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "CampusTransit Pulse",
                "React, FastAPI, Leaflet, WebSockets",
                "Real-time shuttle ETA map built during a 24-hour university hackathon with predictive delay smoothing.",
                "Helps students stop sprinting for late buses with live crowd-sourced shuttle ETAs.",
                "https://github.com/you/campustransit-pulse",
                "Completed",
                json.dumps({
                    "active_task": "Archived post-demo",
                    "blocker": "None",
                    "next_step": "Add screenshots & metrics to portfolio README",
                    "saved_at": now,
                }),
            ),
        )
        p2_id = p2_cur.lastrowid

        # --- 5. Career & Internship Tracker ---
        career_rows = [
            (
                "Stripe",
                "Software Engineering Intern (Summer)",
                "Interview",
                d_str(5),
                "https://stripe.com/jobs",
                "Highlight local-first SQLite reliability + clean API architecture from NotesPulse OS.",
                p1_id,
            ),
            (
                "Figma",
                "Design Systems Intern",
                "Applied",
                d_str(11),
                "https://www.figma.com/careers",
                "Submitted portfolio featuring NotesPulse OS soft pastel dark/light design tokens.",
                p1_id,
            ),
            (
                "TreeHacks",
                "AI & Productivity Track",
                "Saved",
                d_str(18),
                "https://www.treehacks.com",
                "Reuse CampusTransit Pulse lessons for crisp 2-minute live pitch.",
                p2_id,
            ),
        ]
        conn.executemany(
            """
            INSERT INTO career_items (org_name, role_or_track, stage, deadline, url, notes, linked_project_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            career_rows,
        )

        # --- 6. Initial Agent Run Brief ---
        conn.execute(
            """
            INSERT INTO agent_runs (run_time, notes_processed, tasks_created, files_processed, summary_brief, mode)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                now,
                2,
                3,
                1,
                "Morning Brief: welcome to NotesPulse OS! 2 notes are organized, 3 tasks are lined up for today, and 4 OS flashcards are ready for a cozy review session.",
                "smart-fallback",
            ),
        )
