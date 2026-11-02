# Verification record

Checked on 30 October 2026 (Australia/Sydney).

## Integrated Relay desktop

The project in D:\Project\Relay now has its own PC agent, browser/phone viewer, authenticated hub signaling, WebRTC video, screenshot fallback and input relay. RustDesk is optional and is not required.

### Live evidence on this PC

- Started desktop_launcher.py using the project's .venv-desktop interpreter. It started the local hub and the real opt-in Windows desktop agent.
- Owner login and Open desktop succeeded in the actual Relay browser UI.
- Browser showed Live video and an actual Windows desktop, with a 1600×900 video element, readyState 4, and playback advancing to 294.926 seconds.
- Screenshot fallback images of 1280×720 were also received during video setup.
- Stop session cleared the screen and disabled controls. The disconnected notice correctly replaced the live status.
- A second live session opened at phone width. Fullscreen controls were exercised; the phone document and viewer both measured 390px without horizontal content overflow.
- No browser console errors were reported during final UI review.

### Automated checks

- 69 Python tests passed in 72.630 seconds using the live-video environment, including the real synthetic WebRTC peer-to-peer transport test. This covers 17 original Relay tests, 18 native Windows mock tests, 10 remote HTTP session tests, 11 video tests, 9 video-signaling tests, and 4 launcher lifecycle tests.
- Seven browser logic fixture checks passed: letterbox coordinates, bounds, live/fallback freshness, stale-input refusal, input delivery, video cleanup and stop.
- Python compilation, JavaScript syntax checks, PowerShell parsing, and combined base/cloud Docker Compose configuration validation passed.
- Pinned optional video dependencies installed under .venv-desktop: aiortc 1.15.0 and av 17.1.0, with transitive versions recorded in requirements-desktop.txt.

### Security/lifecycle checks

Owner and device authentication, browser/device isolation, origin and CSRF checks, immutable bounded offer/answer messages, session-only ICE credentials, no SDP/frame/input persistence, local opt-in, monotonic relative leases, idle/absolute expiry, stale-screen input gating, bounded at-most-once input, revoke/logout and stop cleanup, safe key release and Windows capture handle cleanup.

### Not verified or outside this build

- Real text entry, mouse gestures, and the local emergency shortcut require a controlled PC/phone test. Native test-window focus could not be established reliably, so no successful real text-entry claim is made. One app-switch shortcut was sent during checking, but it is not counted as a complete input acceptance test.
- Phone mobile-data connectivity, home-screen installation on a physical Android/iPhone, TURN traversal and a public HTTPS hub deployment remain unverified.
- No cloud resources or public tunnel were created. Both laptop-tunnel and cloud hosting options remain prepared for review. Docker configuration was validated; image runtime was not tested.
- Primary monitor and unlocked interactive Windows desktop only. No audio, clipboard synchronization, file transfer, multi-monitor switching, Windows sign-in, administrator/UAC control or unattended Windows service.
- WebRTC video is encrypted between peers. Input and screenshot fallback use the trusted hub; the whole application is not end-to-end encrypted.

All owned QA processes are stopped at the end of the review. Run Start-Desktop.ps1 to start the local hub and desktop agent again. Legacy RustDesk setup remains separately documented in REMOTE-DESKTOP.md.


## Workspace separation review — 2026-10-30

Checked locally in the browser: separate AI and PC navigation; Gemini setup state; OpenAI API provider-scoped request form; PC command history and command-only form. Checked the 390×844 phone layout, including labeled bottom navigation, provider tabs, and desktop tabs; no horizontal document overflow on the reviewed AI page. JavaScript syntax and Python hub compilation passed. No requests were submitted to a paid provider during this review. Codex chat access and cross-network deployment remain outside this UI change.

## Codex and Claude coding adapters — 2026-10-31

- Added separate local coding adapters and UI pages for Codex and Claude Code. Gemini is deferred in the interface, as requested.
- Added project-scoped saved session listing/history, new instructions, continuation into a new branch, task output, cancellation, and one-time supported tool approvals. Session reads do not invoke a model; coding instructions require Relay approval.
- Added Setup-Coding.ps1 and Start-Coding.ps1; coding-only launch does not enable shell jobs or desktop control. Start-Desktop.ps1 -AllowCoding enables the two features together explicitly.
- Installed the official Claude Agent SDK 0.2.175 in the local virtual environment. Its session reader ran successfully, and a real Relay browser request traveled through the hub and PC agent to list this project's Claude sessions (zero found).
- Verified the installed Codex app-server initialization and thread/list protocol against an isolated test home, without model inference. The sandbox could not initialize Codex's normal account database, so existing account-session listing was not claimed as verified. Codex CLI reports logged in via ChatGPT. Claude account status timed out and remains unverified.
- A Claude instruction was submitted through the phone-width UI, observed pending, then rejected; it did not run a model. Codex and Claude history remain separate. No Gemini tab remains. The 390×844 browser layout had equal document/client widths (375px, with the browser scrollbar).
- All 86 Python tests passed in 85.170 seconds, including the synthetic WebRTC loopback. The 17 coding tests cover opt-in, disabled capabilities, offline PCs, project checks, device/lease isolation, no execution before approval, one-time/stale decisions, cancellation, recovery without replay, Codex permission/fork handling, Claude SDK callback transport, and early protocol-notification ordering.
- Seven existing browser viewer fixtures passed. JavaScript syntax, Python compilation, and PowerShell launcher parsing passed.

Still requires live acceptance: real account-backed Codex/Claude instructions and saved-session branches; existing account history under normal PC permissions; actual Android installation, desktop input and mobile-data connectivity. No paid model inference, account sign-in change, public hosting, tunnel, cloud resource, commit or push was performed. Both hosting options remain prepared and unpublished at the user's request. See ANDROID-SETUP.md for the final device steps.
