@echo off
setlocal
cd /d "%~dp0"

echo.
echo   NotesPulse OS — Cozy Student & Career OS
echo   ----------------------------------------

if not exist ".venv" (
    echo Creating virtual environment...
    python -m venv .venv
)

call ".venv\Scripts\activate.bat"

echo Checking dependencies...
python -m pip install -q --upgrade pip
python -m pip install -q -r requirements.txt

if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo Created .env from .env.example (edit anytime to add GEMINI_API_KEY^)
)

echo.
echo Launching at http://127.0.0.1:8000 ...
start "" http://127.0.0.1:8000
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
