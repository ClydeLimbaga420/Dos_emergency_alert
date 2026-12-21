@echo off
REM Run as Administrator. Starts the DOS EMERGENCY server automatically when Windows starts.
cd /d %~dp0
schtasks /Create /TN "DOS Emergency Server" /TR "\"%~dp0start_server.bat\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F
echo.
echo Done. Also set Windows to "never sleep" and to restart after power loss (BIOS: AC Power Recovery = Power On).
pause
