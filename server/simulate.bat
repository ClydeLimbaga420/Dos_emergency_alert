@echo off
cd /d %~dp0
call .venv\Scripts\activate.bat
python simulate_outposts.py --url http://localhost:8000 --admin admin --outposts 10
pause
