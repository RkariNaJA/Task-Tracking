@echo off
REM Start the Web-Tracking server. Run from anywhere; paths are resolved
REM relative to this script.
cd /d "%~dp0.."
python -m uvicorn src.app:app --host 127.0.0.1 --port 8000 --reload
