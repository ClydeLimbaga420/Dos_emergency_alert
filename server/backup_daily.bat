@echo off
REM Daily database backup (called by Windows Task Scheduler at 5:00 PM).
REM Saves a new dated SQLite file into db_backups\ and keeps the last 90.
cd /d %~dp0
if exist .venv\Scripts\activate.bat call .venv\Scripts\activate.bat
python backup_db.py --dir db_backups --keep 90 >> db_backups\backup.log 2>&1
