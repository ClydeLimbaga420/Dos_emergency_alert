# DOS EMERGENCY

Barangay Emergency Response and Communication System
Barangay Poblacion Dos, Malabuyoc, Cebu, Philippines

Outposts send a one-touch alert (with GPS, a description and photos) to the command center at the
barangay hall. Dispatchers hear an alarm, track the incident from **Pending** to **Responding** to **Resolved**,
and can start a live video/audio call with the outpost.

---

## 1. What to install

| Software | Where | Required? | Get it |
|---|---|---|---|
| **Python 3.11 or 3.12** | Server PC | Yes | https://www.python.org/downloads/ (tick **Add python.exe to PATH**) |
| **Tailscale** | Server PC, every phone and computer used away from the hall | Yes, for access from outside the hall | https://tailscale.com/download |
| **Google Chrome or Microsoft Edge** | Command-center PC, TV | Yes | Already on most PCs |
| **Android Studio** | Any one PC, only to build the APK | Optional | https://developer.android.com/studio |
| **WireGuard** | Server PC, phones | Optional (alternative to Tailscale, see `network/README.md`) | https://www.wireguard.com/install/ |

Everything else (FastAPI, SQLite, the maps library) is installed automatically by `setup.bat` or is already included.
You do **not** need Node.js, Docker or a database server.

### Server PC requirements
Windows 10/11, 8 GB RAM, 256 GB SSD, wired network cable, and a UPS. Set Windows sleep to **Never**.
In the BIOS set **Restore on AC Power Loss = Power On**.

---

## 2. Set up the server (Windows)

Extract the zip, for example to `C:\dos-emergency`. Then, inside the `server` folder, do these in order:

| Step | Double-click | What it does |
|---|---|---|
| 1 | `setup.bat` | Installs everything and creates a random secret key |
| 2 | `create_admin.bat` | Creates your first administrator login |
| 3 | `test.bat` | Runs the checks. Expect `30 passed` |
| 4 | `make_cert.bat` | Turns on HTTPS. Type **every address** people will use, separated by spaces (see section 4) |
| 5 | `start_server.bat` | Starts the server. Leave this window open |

When it starts, the first line should say `https://0.0.0.0:8000`. If it says `http://`, HTTPS is not on (see Troubleshooting).

Open the command center on the server PC: `https://localhost:8000/dashboard/`
The browser shows a certificate warning the first time. Choose **Advanced** and **Continue**. This is normal for a self-made certificate.

### Allow other devices through the Windows firewall
Run **as Administrator** (right-click, Run as administrator):
- `server\allow_firewall.bat` for devices on the same Wi-Fi/LAN
- For Tailscale devices, open Command Prompt as Administrator and run:
  ```
  netsh advfirewall firewall add rule name="DOS Emergency (Tailscale)" dir=in action=allow protocol=TCP localport=8000 remoteip=100.64.0.0/10 profile=any
  ```

---

## 3. Addresses

| Where the device is | Address to open |
|---|---|
| The server PC itself | `https://localhost:8000/dashboard/` |
| Same Wi-Fi/router as the server | `https://192.168.254.167:8000/dashboard/` (your server's local IP) |
| Anywhere else, with Tailscale on | `https://100.x.y.z:8000/dashboard/` or `https://dosserver.YOUR-TAILNET.ts.net:8000/dashboard/` |

To find the local IP: Command Prompt, run `ipconfig`, look for **IPv4 Address**.
To find the Tailscale IP: run `tailscale ip -4`.

| Page | Path | Used by |
|---|---|---|
| Command center | `/dashboard/` | Dispatchers and admin on a computer |
| TV board | `/dashboard/tv.html` | The wall TV (read-only) |
| Outpost app | `/outpost/` | Outpost phones |
| App download | `/download` | Android APK (LAN or VPN only) |
| API docs | `/docs` | Technical use |

**Reserve the server's IP** in your router (look for *DHCP reservation* or *address reservation*) so it never changes.

---

## 4. HTTPS (needed for camera, microphone and GPS)

Phones and browsers only allow camera, microphone and GPS on `https://` pages.

**Option A: `make_cert.bat` (works everywhere).** When asked for addresses, enter all of them, for example:
```
192.168.254.167 100.x.y.z
```
(use your real Tailscale number). If you add a name later, or the IP changes, run it again and restart the server.
It also prints a **SHA-256 fingerprint**. Keep it for the Android app.

**Option B: Tailscale certificate (no warnings on phones).**
1. In the Tailscale admin page (https://login.tailscale.com/admin) open **DNS**, turn on **MagicDNS** and **HTTPS Certificates**.
2. On the server, in the `server\certs` folder run:
   `tailscale cert dosserver.YOUR-TAILNET.ts.net` (use the exact full name from the admin page).
3. In `server\.env` set:
   ```
   SSL_CERTFILE=certs/dosserver.YOUR-TAILNET.ts.net.crt
   SSL_KEYFILE=certs/dosserver.YOUR-TAILNET.ts.net.key
   ```
4. Restart the server. Do not run `make_cert.bat` afterwards, since it overwrites those two lines.
5. Repeat step 2 and restart about every 60 days (the certificate lasts about 90).

---

## 5. Tailscale (access from outside the hall)

1. Install Tailscale on the server PC and sign in with an account the barangay will keep.
2. In https://login.tailscale.com/admin/machines rename the server (for example `dosserver`), click **...** and choose **Disable key expiry**.
3. Install Tailscale on each phone and computer, and sign in with the **same account**.
4. Add the Tailscale address to the HTTPS certificate (section 4), add the firewall rule (section 2), and open the Tailscale address on the device.

Test: turn off Wi-Fi on a phone, keep mobile data and Tailscale on, and open the Tailscale address.
Check Tailscale's pricing page for the free-plan limits on users and devices.
If the hall's internet goes down, Tailscale access stops. Outposts on wireless bridges keep working.
For the full VPN option with a small cloud server, see `network/README.md`.

---

## 6. Create outposts and accounts

1. Sign in at `/dashboard/` with your admin account and click **Admin**.
2. **Outposts** tab: add each outpost (a code like `OP1` and a name). Do this **first**.
3. **Users** tab: add the accounts:

| Account for | Role | Outpost dropdown |
|---|---|---|
| Each dispatcher | `dispatcher` | ignored |
| The TV | `display (TV)` | ignored |
| Each outpost phone | `outpost` | choose that outpost |
| Another administrator | `admin` | ignored |

Create one account per person. Disable accounts when people leave. Passwords need 8 or more characters.

| Role | Can do |
|---|---|
| admin | Everything, including the Admin screen, audit log and reopening resolved incidents |
| dispatcher | See all incidents, respond, resolve, add notes and photos, make and take calls |
| outpost | Send alerts, add notes and photos, call the command center, see only its own incidents |
| display | Watch only (TV) |

---

## 7. Set up an outpost phone

1. Connect the phone to the hall network, or turn on Tailscale if it is away from the hall.
2. Open `https://<server address>:8000/outpost/` in Chrome and sign in with the outpost account.
3. Allow **Location**, **Camera** and **Microphone** when asked.
4. Chrome menu, then **Add to Home screen**, so it opens like an app.
5. Keep the phone charged, turn off battery optimization for Chrome (and Tailscale), and keep the screen on when possible.

**Sending an alert:** tap the type of emergency. After 3 seconds it sends (press **Cancel** to stop it). Then add details,
a photo, or press **Call command center**. If there is no connection the alert is saved and sent automatically when the
connection returns, so phone the hall too for urgent cases.

**Dispatcher:** an alarm sounds while anything is Pending. Click the incident, then **Start responding**, call the outpost
if needed, add notes, then **Resolve**.

## 8. Set up the TV

1. Open `https://<server address>:8000/dashboard/tv.html` in the TV's browser.
2. Sign in once with the `display` account.
3. Press **OK** on the "start the board with sound" button.

---

## 9. Keep it running

- **Start automatically:** right-click `server\install_autostart.bat`, Run as administrator.
- **Back up daily at 5:00 PM:** already scheduled as `DOS Emergency Daily DB Backup`. Each run writes a new dated
  `dos_emergency_YYYYMMDD_HHMMSS.db` into `server\db_backups\` (keeps the last 90). To recreate or change the task,
  right-click `server\schedule_backup.bat` and Run as administrator. To make a backup right now, run `server\backup_daily.bat`.
  Copy the files in `server\db_backups\` to a USB drive or another PC.
- **Restore:** stop the server, copy a backup file from `server\db_backups` (or `server\backups`) over
  `server\data\dos_emergency.db`, delete any `dos_emergency.db-wal` and `-shm` files next to it, and start the server.
- **Changed `.env`:** restart the server. Changes to browser files (sound, pages) only need a hard refresh with **Ctrl+F5**.

---

## 10. Android app (optional)

You can skip the APK by using **Add to Home screen** in Chrome. To build the APK, follow `android/README.md`
(Android Studio on Windows). The APK is written but has not been compiled by the author, so expect to build and test it once.
Put the finished file in `android\dist\` and it appears at `/download`.

---

## 11. Connecting far outposts

Outposts more than 5 km away need a network path to the hall: a wireless bridge (works with no internet) or mobile data with
Tailscale or WireGuard. See `network/README.md` for the design, equipment and IP plan, and `docs/TEST_PLAN.md` for
testing (internet failure, many alerts at once, security, UPS).

---

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| `Invalid HTTP request received` in the server window | A browser used `https://` but the server is on plain `http://`. Run `make_cert.bat`, restart, or use `http://` |
| First line still says `http://` after `make_cert.bat` | Run `setup.bat` first (it creates `.env`), then `make_cert.bat` again, then restart |
| `python` is not recognised | Reinstall Python with **Add python.exe to PATH** ticked |
| "Outpost accounts need a valid outpost_id" | Create the outpost first (Admin, Outposts), then choose it in the Users form. Other roles ignore the dropdown |
| Browser certificate warning on a new address | Re-run `make_cert.bat` with that address included, then restart |
| Camera, microphone or GPS do not work | You are on `http://`. Use the `https://` address |
| Phone cannot reach the server | Same network or Tailscale on? Add the firewall rules (section 2) |
| Cannot sign in | Usernames are not case sensitive. After 5 wrong attempts wait 5 minutes |
| No alarm sound | Click once on the page. Browsers block sound until you interact. Hard refresh with Ctrl+F5 after changes |
| Outpost shows offline | It must send a heartbeat every 30 seconds. Check its network or Tailscale |
| Map is grey | Map pictures need internet. Coordinates and the Google Maps link still work |
| TV has no sound | Press OK on the sound button after the page loads |
| Call does not connect | Use HTTPS, allow camera and microphone, check both sides are online, test on the local network first |
| Port 8000 already in use | Change `PORT` in `server\.env`, restart |

---

## Folder overview

```
dos-emergency/
  README.md          This guide
  server/            Backend, .bat scripts, tests
  dashboard/         Command center and TV board
  outpost-app/       Outpost phone app (web)
  shared/            Shared code (calls, alarm, live updates)
  android/           APK project and dist/ folder
  network/           VPN, wireless bridges, hardware guide
  docs/              Test plan
```

## Security summary
Passwords are hashed. Five failed sign-ins lock an account for 5 minutes. Roles limit what each account can do. All sign-ins
and changes are logged (Admin, Audit log). Photos are checked to be real images. HTTPS and VPN keep traffic private.
The server must never be exposed directly to the public internet, so do not forward router ports to it.