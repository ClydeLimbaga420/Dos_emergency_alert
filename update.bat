@echo off
REM DOS EMERGENCY - pull the latest update from GitHub
REM Double-click this file in the project root. Your .env, database, uploads and certificates stay.
setlocal
cd /d "%~dp0"

git --version >nul 2>&1
if errorlevel 1 (
  echo Git was not found. Install Git from https://git-scm.com/download/win
  pause
  exit /b 1
)

if not exist .git (
  echo This folder is not a Git checkout. Run update.bat from the dos-emergency folder.
  pause
  exit /b 1
)

git remote set-url origin https://github.com/ClydeLimbaga420/Dos_emergency_alert.git
git pull --ff-only
if errorlevel 1 (
  echo.
  echo Could not update automatically. Read the message above.
  echo Stop the server first, then run update.bat again.
  pause
  exit /b 1
)

if exist server\.venv\Scripts\activate.bat (
  echo.
  echo Installing any new Python requirements...
  call server\.venv\Scripts\activate.bat
  pip install -r server\requirements.txt
  if errorlevel 1 (
    echo Could not install the new requirements. Check your internet connection.
    pause
    exit /b 1
  )
)

echo.
echo Update complete. Restart the server if it is running: server\start_server.bat
pause
