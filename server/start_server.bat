@echo off
cd /d %~dp0
call .venv\Scripts\activate.bat

REM Pull the latest update from GitHub before starting. If this fails, start the current version.
git --version >nul 2>&1
if not errorlevel 1 (
  echo Checking GitHub for updates...
  git pull --ff-only
  if errorlevel 1 echo Update check failed. Starting the current version.
)

python run_server.py
pause
