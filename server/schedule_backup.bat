@echo off
REM Creates the daily 5:00 PM database backup task in Windows Task Scheduler.
REM Run as Administrator so it also runs when nobody is logged on.
cd /d %~dp0
net session >nul 2>&1
if not errorlevel 1 (
  schtasks /Create /TN "DOS Emergency Daily DB Backup" /TR "\"%~dp0backup_daily.bat\"" /SC DAILY /ST 17:00 /RU SYSTEM /RL HIGHEST /F
) else (
  echo Not running as Administrator: the task will run only while this user is logged on.
  schtasks /Create /TN "DOS Emergency Daily DB Backup" /TR "\"%~dp0backup_daily.bat\"" /SC DAILY /ST 17:00 /RU "%USERNAME%" /IT /F
)
if errorlevel 1 (
  echo Could not create the scheduled task. Run this file as Administrator.
) else (
  echo Scheduled: every day at 5:00 PM -^> %~dp0db_backups
)
echo.
pause
