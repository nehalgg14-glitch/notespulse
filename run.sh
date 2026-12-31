#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo ""
echo "  NotesPulse OS — Cozy Student & Career OS"
echo "  ----------------------------------------"

if [ ! -d ".venv" ]; then
  echo "Creating virtual environment..."
  python3 -m venv .venv
fi

# shellcheck disable=SC1091
source .venv/bin/activate

echo "Checking dependencies..."
python -m pip install -q --upgrade pip
python -m pip install -q -r requirements.txt

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "Created .env from .env.example (add GEMINI_API_KEY anytime)"
fi

echo ""
echo "Launching at http://127.0.0.1:8000 ..."
(sleep 1 && (command -v open >/dev/null && open http://127.0.0.1:8000 || command -v xdg-open >/dev/null && xdg-open http://127.0.0.1:8000 || true)) &
exec python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
