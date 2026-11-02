# Android setup for Relay

Status: prepared locally; public hosting is intentionally not activated.

1. Choose either the laptop HTTPS tunnel or the cloud hub procedure in README.md when ready. Keep Relay owner/device authentication enabled. Set RELAY_PUBLIC_URL to the exact HTTPS origin.
2. Pair the computer with that hub. For coding only, run Start-Coding.ps1 with -Hub, -Pair and a new -AgentState path. For desktop plus coding, use desktop_launcher.py with --hub, --pair, a new --agent-state, and --allow-coding. Do not reuse credentials belonging to a different hub.
3. Open the HTTPS address in Chrome on Android and sign in using the owner token privately. Use Install on phone or Chrome’s Add to home screen / Install app action when available.
4. Open AI work for Codex or Claude. Choose a project, refresh sessions, read history, and submit an instruction for review. Inspect the instruction before approval; review tool prompts in task details.
5. Open PC access for the desktop. Start the PC desktop agent, open its screen, and check tap, keyboard, scrolling, and Stop session using a harmless test document. Confirm Ctrl+Alt+F12 disables control on the PC.
6. Turn off phone Wi-Fi and repeat over mobile data. Confirm both coding and desktop work and that stopping/revoking disconnects access. Keep the PC awake. WebRTC may need TURN; the screenshot fallback uses the HTTPS hub when direct video cannot connect.

No real Android installation, mobile-data connection, or provider-backed coding turn has been verified in the local development environment. Browser testing at phone width is a layout check, not a physical-phone test.

Local start:

```powershell
Set-Location -LiteralPath 'D:\Project\Relay'
.\Setup-Coding.ps1
.\Start-Coding.ps1
# Or desktop and coding together:
.\Start-Desktop.ps1 -AllowCoding
```

You still need local Codex/Claude sign-in and the final hosting choice. No RustDesk dependency is required for Relay’s built-in desktop viewer.
