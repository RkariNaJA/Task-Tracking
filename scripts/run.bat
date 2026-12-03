@echo off
REM Start the Web-Tracking server with auto-reload. Run from anywhere; paths
REM are resolved relative to this script.
REM
REM   scripts\run.bat                 local only  (127.0.0.1)
REM   scripts\run.bat 192.168.1.92    reachable on the network at that address
cd /d "%~dp0.."
set "HOST=%~1"
if "%HOST%"=="" set "HOST=127.0.0.1"
py -m uvicorn src.app:app --host %HOST% --port 9040 --reload
