# Stage 8: Test plan

Run the automated tests first, then the field tests. Record date, tester and result.

## 1. Automated (on the server PC)
| Test | How | Pass if |
|---|---|---|
| Unit/API tests | `server\test.bat` | `30 passed` |
| Simultaneous alerts | Start the server, run `server\simulate.bat` | 10/10 alerts accepted and seen on the live feed, delay well under 1 s on the LAN |
| Backup and restore | `backup.bat`, stop server, copy the backup over `data\dos_emergency.db`, start | Incidents are all still there |

## 2. Core workflow (every outpost, every release)
1. Sign in on the outpost phone. Dashboard shows the outpost **online** (green) within 30 s.
2. Tap each category once: the countdown appears; **Cancel** stops it; letting it finish sends it.
3. Dashboard: the siren for that category sounds at full volume (fire = T3 evacuation horn, medical = ambulance hi-lo, crime = police yelp/wail, accident = rapid crash horn, other = triple beep), card flashes red, TV board shows it, location and (if sent) photo appear.
4. Dispatcher clicks **Start responding**: the phone shows "Help is being sent". Resolve: the phone shows Resolved.
5. Outpost adds a note and a photo: both appear on the dashboard.
6. Search by outpost, category, date and text finds the incident; the activity log shows who did what and when.

## 3. Calls
| Test | Pass if |
|---|---|
| Outpost calls command center (LAN) | Dashboard rings, accept connects video and audio both ways |
| Command center calls outpost | Phone rings, answer connects |
| Over VPN and over mobile data | Same result, acceptable picture |
| Decline / hang up / no answer | Both sides return to idle, no stuck screens |
| Camera denied | Audio-only call still works |

## 4. Internet failure and local fallback
| Test | Steps | Pass if |
|---|---|---|
| Hall internet down | Unplug the router's WAN cable | Outposts on wireless bridges and hall LAN keep working fully |
| VPN outposts during outage | Same | They show "reconnecting"; an alert sent now is **queued** on the phone and delivered automatically when the link returns |
| Server restart | Reboot the server PC | It starts by itself (install_autostart.bat); phones reconnect without logging in again |
| Outpost link down | Unplug an outpost radio | Dashboard marks it offline within about 90 s |

## 5. Multiple simultaneous incidents
Raise alerts from at least 3 real phones at the same moment plus `simulate.bat`.
Pass if every alert appears, the alarm keeps ringing until each one leaves **Pending**, and statuses update independently.

## 6. Security
| Test | Pass if |
|---|---|
| Wrong password 5 times | Account locks for 5 minutes; audit log shows `login_failed` and `login_blocked` |
| Outpost account tries admin pages / other outposts' incidents | Refused (403/404) |
| Open `/api/incidents` without signing in | 401 |
| Disabled account | Cannot sign in; an existing session stops working |
| Upload a non-image renamed `.jpg` | Rejected |
| From a phone on ordinary mobile data **without the VPN**, open the server address | **Cannot connect** (server is not on the public internet) |
| Scan the hall's public IP (`nmap -p 1-10000 <ip>` from outside) | Port 8000 closed |
| Browser shows https and the camera/GPS prompts appear | Yes |
| Review **Admin > Audit log** | Logins and changes are listed with times and IPs |

## 7. Power (UPS)
1. With everything running, unplug the UPS from the wall. Server, router, switch and bridges stay up.
2. Time how long until shutdown. Write it down. It must cover your longest expected outage, or shut down cleanly first.
3. Let it die, restore power: server must boot, start the service, and the dashboard must work with all data intact.

## 8. Acceptance sign-off per outpost
Outpost name ____  Date ____  Link type (bridge / internet+VPN) ____
[ ] online on dashboard  [ ] alert received  [ ] GPS correct  [ ] photo ok  [ ] call ok  [ ] queued-alert test ok  [ ] staff trained  Signed ____
