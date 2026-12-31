"""Configuration loader for NotesPulse OS.

Reads optional values from `.env` at the project root without ever
hardcoding secrets.
"""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# Load .env if python-dotenv is installed
try:
    from dotenv import load_dotenv

    load_dotenv(BASE_DIR / ".env")
except ImportError:
    # Minimal .env reader fallback so zero-dependency imports still work
    env_path = BASE_DIR / ".env"
    if env_path.exists():
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            os.environ.setdefault(key, val)


DB_PATH: Path = Path(os.getenv("NOTESPULSE_DB_PATH", str(BASE_DIR / "notespulse.db")))
if not DB_PATH.is_absolute():
    DB_PATH = BASE_DIR / DB_PATH

INBOX_DIR: Path = Path(os.getenv("NOTESPULSE_INBOX_DIR", str(BASE_DIR / "inbox_files")))
if not INBOX_DIR.is_absolute():
    INBOX_DIR = BASE_DIR / INBOX_DIR

FRONTEND_DIR: Path = BASE_DIR / "frontend"

# Antigravity / Gemini configuration (kept purely in environment)
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
ANTIGRAVITY_MODEL: str = os.getenv("ANTIGRAVITY_MODEL", "").strip()
AGENT_MAX_NOTES_PER_RUN: int = int(os.getenv("AGENT_MAX_NOTES_PER_RUN", "5"))
AGENT_MAX_FILES_PER_RUN: int = int(os.getenv("AGENT_MAX_FILES_PER_RUN", "4"))

HOST: str = os.getenv("NOTESPULSE_HOST", "127.0.0.1")
PORT: int = int(os.getenv("NOTESPULSE_PORT", "8000"))

ALLOWED_UPLOAD_EXTENSIONS = {".md", ".txt", ".pdf", ".csv", ".rst"}

# Ensure watched directory exists
INBOX_DIR.mkdir(parents=True, exist_ok=True)
