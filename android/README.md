# Android app (outpost)

The Android app is a thin wrapper around the outpost web app that the barangay server hosts at
`/outpost/`. It adds: permission prompts for location, camera and microphone, screen-always-on,
a server-address setting, and optional certificate pinning for a self-signed HTTPS server.
All emergency logic lives on the server, so the app rarely needs rebuilding.

> **Important:** this project was written and reviewed but **could not be compiled in the environment
> where it was created** (no Android SDK there). Expect to build it once in Android Studio and fix
> any small version prompts Android Studio shows. The web app it wraps *was* tested end to end.

## Why not Kivy?
Kivy has no reliable WebRTC support, so live video calls would be very hard. A WebView app reuses the
phone's own browser engine for video, audio, GPS and photos, and gets bug fixes from system updates.

## Option A: no APK at all (fastest)
With HTTPS enabled on the server, open `https://<server>:8000/outpost/` in Chrome on the phone, then
menu > **Add to Home screen**. It behaves like an app (full screen, icon, works offline for startup).

## Option B: build the APK (Windows)
1. Install **Android Studio** (https://developer.android.com/studio). Accept its SDK downloads.
2. **File > Open** and choose this `android` folder. Wait for "Gradle sync" to finish (needs internet the first time).
3. Plug in a phone with USB debugging, or use the emulator, and press **Run** to test.
4. Make the installable file: **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
   The debug file is `app\build\outputs\apk\debug\app-debug.apk`.
5. **For real use, make a signed release:** **Build > Generate Signed Bundle / APK > APK**, create a
   keystore, and **back the keystore file and its passwords up offline** (without it you cannot update
   installed phones in place).
6. Copy the APK into `android\dist\` (for example `dos-emergency.apk`). The server then lists it, with a
   SHA-256 checksum, at `http://<server>:8000/download`, reachable on the LAN/VPN only.

## Installing on a phone
1. Open `http://<server>:8000/download` on the phone (on the LAN or VPN), tap the file.
2. Android asks to allow "Install unknown apps" for the browser: allow it once.
3. Open **DOS Emergency**. On first launch enter the server address, e.g. `https://192.168.10.10:8000`.
4. Allow Location, Camera and Microphone when asked. Sign in with the outpost account.

## Self-signed HTTPS
Run `make_cert.bat` on the server (see the main README) and copy the printed **SHA-256 fingerprint**
into the app's server settings (long-press the Back button to open them). The app then trusts
exactly that certificate for exactly that address, with no certificate to install on the phone.

## Changing the server address later
Long-press the **Back** button inside the app.
