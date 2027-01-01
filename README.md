# NotesPulse OS

**A local-first Student & Career Operating System** that brings daily notes, tasks, PDF-to-flashcard study tools, project tracking, and career prep into one calm, fast workspace.

> **Live Demo:** [https://notespulse-os1.onrender.com/](https://notespulse-os1.onrender.com/)  
> *(Hosted on Render's free tier — it may take ~30 seconds to wake up on the first visit. The live demo runs with sample data.)*

---

## Why I Built This
As a student, I was constantly bouncing between Notion, Todoist, Anki, Downloads folders, and spreadsheets just to keep college and career prep organized. I wanted one lightweight, privacy-first app running right on my laptop—where messy notes and dropped lecture PDFs can automatically turn into structured tasks, summaries, and revision flashcards.

---

## Core Spaces
- **Daily Notes** — Quick capture for class notes, ideas, and daily logs without worrying about manual sorting.
- **Tasks & Deadlines** — Track action items, priorities, and upcoming due dates in one place.
- **Study & Flashcards** — Drop lecture PDFs or study sheets into `./inbox_files/` and generate quick summaries and spaced-repetition flashcards.
- **Career Tracker** — Manage internship applications, roles, statuses, and follow-ups.
- **Projects Hub** — Keep hackathon ideas, ongoing builds, and portfolio links organized side by side.
- **Focus Workspace** — A clean, distraction-free view to stay on top of what matters today.

---

## Tech Stack
- **Backend:** Python, FastAPI, Uvicorn
- **Database:** SQLite (local-first storage)
- **Frontend:** HTML, Tailwind CSS, JavaScript
- **Background Worker:** CLI/cron-ready Python worker (`backend.agent_worker`) with local fallback analysis and optional live AI sync

---

## Project Structure
```text
notespulse-os/
├── backend/              # FastAPI server, database models, and background worker
├── frontend/             # UI templates, styles, and client-side JS
├── inbox_files/          # Local drop folder for personal PDFs/slides (gitignored)
├── .env.example          # Environment variable template
├── .gitignore            # Excludes private DB, .env, .venv/, and inbox_files/
├── requirements.txt      # Python dependencies
├── start.bat             # One-click launcher for Windows
└── run.sh                # One-click launcher for macOS / Linux
```
## 4 Customizable Themes
Switch up the vibe of your workspace depending on your mood:
- **Cute, Calm & Cozy** — Soft, comforting aesthetic with playful emojis for relaxed study sessions.
- **Light Mode** — A clean, bright take on the cozy style for crisp daytime focus.
- **Superhero HQ** — A sleek, high-energy command-center theme built for powering through deadlines.
- **Wizarding School** — A magical, Hogwarts-inspired aesthetic to turn late-night studying into a spellbinding session.

---

## Run Locally

### 1. Clone the repository
```bash
git clone [https://github.com/nehalgg14-glitch/notespulse-os.git](https://github.com/nehalgg14-glitch/notespulse-os.git)
cd notespulse-os
```

### 2. Quick Start
- **Windows:** Double-click `start.bat` (or run `.\start.bat` in PowerShell)
- **macOS / Linux:** Run `./run.sh`

### 3. Manual Setup (optional)
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload
```
Open `http://127.0.0.1:8000` in your browser. On first launch, the app initializes a fresh local `notespulse.db` with sample data.

---

## Optional: Live AI Background Sync
By default, NotesPulse OS runs a local fallback analyzer so every feature works offline with zero setup. To enable live AI sync:

```bash
pip install google-antigravity
```

Copy `.env.example` to `.env` and add your API key:
```env
GEMINI_API_KEY=your_api_key_here
```

You can also run the background worker directly from the terminal (or schedule it with Task Scheduler / cron):
```bash
python -m backend.agent_worker
```

---

## Privacy by Design
Personal data stays on your machine. The repository's `.gitignore` excludes:
- `.env` (API keys & secrets)
- `notespulse.db`, `notespulse.db-shm`, `notespulse.db-wal` (your personal database)
- `inbox_files/` (your dropped PDFs and slides)
- `.venv/` (local virtual environment)

---

## License
Built as a personal student & portfolio project by **Nehal Garg** ([@nehalgg14-glitch](https://github.com/nehalgg14-glitch)).ning briefs
