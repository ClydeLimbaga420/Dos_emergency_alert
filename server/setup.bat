@echo off
REM DOS EMERGENCY - one-time setup (Windows)
cd /d %~dp0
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
if not exist .env copy .env.example .env
python make_env.py
echo.
echo Setup complete.
echo Next: create_admin.bat, then test.bat, then make_cert.bat (HTTPS), then start_server.bat
pause
