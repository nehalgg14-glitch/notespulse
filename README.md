# NotesPulse OS 🌸

A calm, cute, local-first **Student, Task, Study & Career Operating System** that replaces scattered Notion notes, Todoist lists, Anki decks, and internship spreadsheets in one lightweight app.

## Project Folder Structure

```text
notespulse-os/
├── backend/
│   ├── __init__.py
│   ├── main.py              # FastAPI REST API + SPA static serving
│   ├── config.py            # Safe .env loader & path configuration
│   ├── database.py          # SQLite schema (7 relational tables + foreign keys)
│   ├── schemas.py           # Pydantic v2 request/response models
│   ├── agent_worker.py      # Google Antigravity SDK worker + SHA-256 + fallback
│   └── seed.py              # Idempotent sample data seeder
├── frontend/
│   ├── index.html           # 6 connected spaces + command palette + Pulse mascot
│   ├── css/styles.css       # Cozy Dark (Midnight Lavender) & Cream Light themes
│   └── js/
│       ├── api.js           # REST client
│       ├── views.js         # Renderers for all 6 spaces + 3D flashcards
│       └── app.js           # Router, theme toggle, keyboard shortcuts, sparkles
├── inbox_files/             # Watched local folder for dropped PDFs / Markdown
├── .env.example             # Safe env template (never hardcode keys)
├── requirements.txt         # Lightweight Python deps
├── start.bat                # One-command Windows launcher
└── run.sh                   # One-command macOS/Linux launcher
```

## Quick Start (One Command)

**Windows:**
```bat
start.bat
```

**macOS / Linux:**
```bash
chmod +x run.sh && ./run.sh
```

Then open **http://127.0.0.1:8000**. On first launch, `notespulse.db` is created automatically and seeded with realistic sample notes, tasks, flashcards, a sample OS study sheet in `./inbox_files/`, two projects, and three career entries.

## Optional: Enable Live Google Antigravity SDK Sync

By default, NotesPulse OS runs a fast, deterministic **smart-fallback** analyzer so every button works offline with zero setup. To upgrade to live Antigravity agent sync:

```bash
pip install google-antigravity
```

Then set your key inside `.env` (copied from `.env.example`):

```env
GEMINI_API_KEY=your_api_key_here
```

You can also run the background worker directly from the CLI (or hook it up to Task Scheduler / cron):

```bash
python -m backend.agent_worker
```

## Keyboard Shortcuts

- `1`–`6` — Switch between Today, Daily Notes, Tasks, Study Engine, Career, Projects Vault
- `Ctrl + K` / `⌘ + K` — Quick Jump command palette
- `Ctrl + S` / `⌘ + S` — Save current Daily Note immediately
- `Space` — Flip flashcard in Study Engine
- `1` / `2` / `3` — Rate flashcard (`Again` / `Good` / `Easy`)
- `Esc` — Close modal or command palette

## Database Tables (`notespulse.db`)

- `daily_notes` — Date-based markdown notes, AI summaries, tags, related note links
- `tasks` — CRUD tasks with priority, status, category, due dates & FK to `daily_notes`
- `documents` — SHA-256 deduplicated files from `./inbox_files/` with summaries & formulas
- `flashcards` — SM-2 spaced-repetition cards with FK to `documents`
- `career_items` — Internships/hackathons/certs with FK to `projects`
- `projects` — Portfolio vault + `"Where I Left Off"` focus checkpoints
- `agent_runs` — Background sync history & morning/evening briefs
