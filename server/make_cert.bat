@echo off
cd /d %~dp0
call .venv\Scripts\activate.bat
echo Enter every address phones/computers will use, separated by spaces.
echo Example: 192.168.10.10 10.10.0.2
set /p ADDR=Addresses: 
python make_cert.py %ADDR%
pause
