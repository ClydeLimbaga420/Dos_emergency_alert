@echo off
REM Run as Administrator on the hall server. Allows port 8000 ONLY from the VPN subnet and the hall LAN.
netsh advfirewall firewall delete rule name="DOS Emergency (VPN+LAN)" >nul 2>&1
netsh advfirewall firewall add rule name="DOS Emergency (VPN+LAN)" dir=in action=allow protocol=TCP localport=8000 remoteip=10.10.0.0/24,192.168.10.0/24,192.168.20.0/24 profile=any
echo Done. Port 8000 is open only to 10.10.0.0/24, 192.168.10.0/24 and 192.168.20.0/24.
pause
