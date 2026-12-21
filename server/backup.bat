@echo off
cd /d %~dp0
call .venv\Scripts\activate.bat
python backup_db.py --uploads
pause
