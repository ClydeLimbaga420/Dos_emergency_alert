@echo off
REM DOS EMERGENCY - one-click first-time setup (no Docker, no code edits)
REM Installs the Python requirements, then runs the interactive setup script.
cd /d "%~dp0server"

git --version >nul 2>&1
if errorlevel 1 (
  echo Git was not found. Installing Git with winget...
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
  if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
  git --version >nul 2>&1
  if errorlevel 1 (
    echo Could not install Git. Install it from https://git-scm.com/download/win and run setup again.
    pause
    exit /b 1
  )
)

python --version >nul 2>&1
if errorlevel 1 (
  echo Python was not found. Install Python 3.11 or 3.12 from python.org and tick "Add python.exe to PATH".
  pause
  exit /b 1
)

if not exist .venv python -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
if errorlevel 1 (
  echo Could not install the Python requirements. Check your internet connection and try again.
  pause
  exit /b 1
)

python setup_cli.py
echo.
echo All done. Start the server with server\start_server.bat
pause
