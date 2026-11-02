# Relay apps 0.6.2

Relay has separate Windows and Android apps. Codex / Claude workspaces and PC access remain separate sections. Gemini is deferred.

## Windows

Extract the entire relay-windows-x64.zip, then open Relay.exe. Keep the runtime folder beside it. Python and .NET are bundled. Microsoft Edge WebView2 Runtime must be installed: https://developer.microsoft.com/microsoft-edge/webview2/.

Choose your project folder, opt into the permissions you want, and select Start connection. Local mode uses port 8788 and signs in automatically. After connecting, the setup panel collapses to give your workspace more room. Select Connection in the top bar to reopen it and disconnect. Closing the app or selecting Disconnect stops its agent and local hub. Keep the PC awake and the app open during remote access. Ctrl+Alt+F12 disables desktop control locally.

This portable x64 build is not code-signed and does not install a Windows service or start at login. It controls the current unlocked desktop, not Windows sign-in, UAC secure desktop, or a sleeping PC.

Codex must be installed and signed in on the PC. The bundled Claude SDK CLI also needs your Claude account login. From a terminal in the extracted folder, use runtime\relay-runtime.exe with arguments --claude-worker --login to sign in. Build checks do not submit model requests.

Settings and credentials stay under the Windows user's LocalAppData\Relay folder. Do not share this data folder. Pairing codes are not saved in app settings.

## Android

Transfer relay-android-0.6.2-debug.apk to your phone and open it using Android's normal package installation flow. It requires Android 8 or newer and is signed with a local development key. It is a personal-test build, not a Play Store release.

Open Relay, enter your HTTPS hub address, and select Connect to hub. Sign in with that hub's owner token. The app uses Android System WebView for Relay's workspace and desktop viewer. It requests only internet permission. It requires a valid HTTPS certificate. Changing hubs clears the previous session; leaving the app stops the active desktop viewer.

## Different networks

Hosting is still unpublished, as requested. Local Windows mode alone is not reachable from a phone on another network.

After enabling your chosen hosting option, enter the same HTTPS hub address in both apps. In Windows, turn off local mode and pair using a one-time code created in that hub. Use a PC browser for the initial hosted-hub login and pairing code. The PC connects outbound. Do not expose port 8788 directly. Existing Compose, Caddy, and tunnel configurations remain prepared; video on restrictive networks can require TURN, with the image relay as fallback.

Physical Android installation and a phone-to-PC test across different networks remain to be performed after hosting is enabled.

## Source builds

Source: apps/windows, apps/android, apps/runtime. Build scripts: apps/scripts.

Windows requires the .NET 9 SDK and a Python environment with requirements-desktop.txt, requirements-coding.txt, and PyInstaller 6.22.3. Run Build-Windows.ps1.

Android requires JDK 17, Gradle 8.11.1, Android platform 35 and build tools 35.0.0. Run Build-Android.ps1 with JdkHome, SdkHome, and GradleHome paths after accepting/installing SDK packages.

Source packages exclude credentials, keys, account settings, project data, and build caches.

## Design update

The 0.6.2 update adapts the latest Stitch screens into the working app: project cards with search and review filters, distinct Codex and Claude surfaces, a contextual request-review dialog, formatted output, and light/dark appearance. Android onboarding follows the phone's system appearance, including an OLED-dark palette. Workspaces and PC access remain separate.

Windows publishing and Android APK compilation passed. Android lint reported 0 errors and 2 existing warnings (WebView JavaScript and untranslated connection text). APK signing verified; 16 Android URL-boundary checks, UI presentation regressions, and remote-viewer fixtures passed. Desktop and phone-sized web layouts were checked with clearly marked sample data. Physical Android installation and cross-network remote control have not been verified for this build.
