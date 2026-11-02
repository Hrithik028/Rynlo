# Relay desktop

Relay now has its own Windows-to-browser remote desktop system. The viewer, agent, pairing, input, session management, and hosting are part of Relay. RustDesk is not required. The optional legacy links remain available separately.

## Run this build

Everything is in D:\Project\Relay. Live-video dependencies are already installed in this checkout's .venv-desktop environment.

~~~powershell
cd D:\Project\Relay
.\Start-Desktop.ps1
~~~

The launcher starts a local hub if needed and runs the desktop agent in the same terminal. It uses the reviewed work\preview-state and work\preview-agent.json paths. Keep the terminal open. It does not kill an existing agent: stop any older instance using the same state file first. On a fresh local setup it pairs the PC using a temporary local owner session, then logs that temporary session out.

Open http://127.0.0.1:8787/#desktop. Retrieve the owner token locally and enter it in the sign-in page:

~~~powershell
python hub.py --state work\preview-state --show-token
~~~

Choose Open desktop. Keep Windows awake and unlocked. The dashboard shows whether the session is using Live video or Screenshot fallback.

If script policy prevents the wrapper from running:

~~~powershell
.\.venv-desktop\Scripts\python.exe desktop_launcher.py
~~~

On another Windows installation, install Python 3.11+ and run Setup-RelayDesktop.ps1 once. This creates a project-local environment and installs the pinned requirements-desktop.txt packages. Without these optional packages, Relay can still use its screenshot transport with standard Python. The hub itself remains standard-library-only.

## Phone experience

Open your internet-accessible HTTPS hub address on the phone, sign in, then open Remote desktop. No separate desktop-control app is needed.

The phone interface supports touch click, right-click, double-click, dragging, scrolling, multiline text entry, navigation keys and common shortcuts. Fullscreen and original-size/pan controls help on small screens. Use Install on phone, or the browser's Install app/Add to Home Screen menu. iPhone uses Share → Add to Home Screen. This is a browser-installed app, not an Android APK or App Store binary.

The service worker does not cache workspace pages, API responses, credentials, or screens. Its only offline behavior is a reconnect page. Network access and a running hub/PC remain necessary.

## Connections across different networks

Two hosting options remain prepared; neither has been published in this session:

- Laptop hub: use an authenticated/private HTTPS tunnel to the local hub and keep the laptop, hub, tunnel and PC agent running.
- Cloud/self-hosted hub: use compose.yaml plus compose.cloud.yaml with your domain, HTTPS and persistent storage. The computer agent connects outward to that hub.

Set RELAY_PUBLIC_URL to the hub's HTTPS origin. Both the PC agent and phone must use that same hub. A separately deployed hub has separate owner credentials and pairing state. Pair the PC there using a single-use code from Computers → Pair a computer:

~~~powershell
.\.venv-desktop\Scripts\python.exe desktop_launcher.py --hub https://relay.example.com --agent-state .state\cloud-agent.json --pair YOUR_SINGLE_USE_CODE --root D:\Project
~~~

Omit --pair on later launches. Keep the owner token and device state private. A localhost URL on the phone points to the phone, not the PC.

### Live-video routing

Live video uses WebRTC, targeting up to 15 frames per second at up to 1600×900. Actual rate depends on capture, encoding, decoding and network capacity. NAT/firewall traversal may require your own or an authorized STUN/TURN server. Relay does not silently contact a public STUN service.

Set RELAY_ICE_SERVERS on the hub to a JSON array. For example, substitute your own provider details:

~~~json
[{"urls":["turn:turn.example.com:3478?transport=udp","turn:turn.example.com:3478?transport=tcp"],"username":"YOUR_TURN_USER","credential":"YOUR_TURN_PASSWORD"}]
~~~

TURN credentials are delivered only within authenticated desktop sessions and are not placed in the public dashboard or persisted in Relay's database. Use scoped credentials from your provider and keep the .env file out of source control. Empty/[] uses local ICE candidates only. Invalid configuration disables live video while preserving screenshot fallback.

If video cannot connect, the same viewer falls back to authenticated HTTPS PNG frames, up to two frames per second at up to 1280×800. This fallback needs only the reachable HTTPS hub, with no incoming PC port or TURN requirement. It can consume significant bandwidth and is less smooth than live video.

## Stop and access controls

- Stop session or close the viewer to end remote access for that session.
- Moving the browser page to the background ends the session; reconnect when returning.
- Ctrl+Alt+F12 on the PC disables desktop mode until its agent restarts.
- Ctrl+C in the launcher terminal stops the agent and any hub started by that launcher. A previously running hub is left alone.
- Revoke the device in Relay to invalidate its credential. Owner logout ends that browser's sessions.

Desktop access is opt-in with --allow-desktop, enabled explicitly by Start-Desktop.ps1. Only the authenticated owner can start a session, bound to that exact browser login and PC. Sessions expire after 15 seconds without viewer keepalives or 20 minutes maximum. Relative, monotonic leases avoid relying on synchronized PC/hub clocks. Inputs have a two-second lifetime, are bounded and validated, and are not replayed after uncertain delivery. Input is blocked when the viewed screen or PC stream report is stale.

## Privacy and encryption

WebRTC video is encrypted between the browser and PC using the WebRTC transport. The trusted hub handles authenticated offer/answer signaling (which can include network addresses). Keyboard/mouse input still passes through the HTTPS hub, and the screenshot fallback passes decrypted frames through hub memory. Therefore this entire application is not end-to-end encrypted. No frames, typed text, or video negotiations are recorded in SQLite, browser storage, or application logs. Session start/end audit events remain in activity history.

## What was verified

This PC's actual Windows desktop was captured and displayed as a live 1600×900 stream in the browser for several minutes. Screenshot fallback was also visible during negotiation. Stop cleared the video and disabled inputs. The native agent, HTTP protocol, video transport, and browser-input behavior have automated coverage, including a real synthetic video stream between local WebRTC peers.

Actual text entry, mouse gestures and the emergency hotkey still need a controlled real-device test: an isolated Windows editor could not be reliably focused during automated validation. A phone on mobile data, browser home-screen installation, and a hosted HTTPS/TURN deployment have not been verified.

For acceptance testing, open a blank editor on the PC, connect on the phone with Wi-Fi off, send harmless text, try a click/drag/scroll, then Stop. Reconnect and press Ctrl+Alt+F12 on the PC; control must cease until the agent restarts.

## Limits

Primary monitor and unlocked interactive Windows desktop only. No audio, clipboard synchronization, file transfer, multi-monitor switching, Windows sign-in control, unattended service, or administrator/UAC prompt control. Ctrl+C/Ctrl+V affect the PC clipboard; they do not synchronize it with the phone. Administrator prompts remain outside the agent's privilege level.

Implementation references: [aiortc API](https://aiortc.readthedocs.io/en/latest/api.html), [WebRTC connectivity](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity), [Microsoft SendInput](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-sendinput).
