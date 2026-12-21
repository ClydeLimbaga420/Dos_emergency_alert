@echo off
REM Run as Administrator. Allows port 8000 on PRIVATE networks only.
netsh advfirewall firewall add rule name="DOS Emergency Dev" dir=in action=allow protocol=TCP localport=8000 profile=private
pause
