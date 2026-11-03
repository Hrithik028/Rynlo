# Relay Anywhere through Cloudflare

Relay Anywhere connects your phone to Relay on your laptop through a temporary Cloudflare HTTPS address. The devices can use different networks. The hub, project files, Codex/Claude connections, and desktop agent still run on the laptop; this setup does not move them to Cloudflare Workers.

No Cloudflare account or domain is needed for the selected Quick Tunnel. Keep the laptop awake, connected to the internet, and the launcher running. Closing its terminal or stopping the tunnel ends remote access. Cloudflare describes Quick Tunnels as a development/testing feature with no uptime guarantee; each launch creates a new address.

## Start on Windows

For a fresh checkout, prepare the Python dependencies using `Setup-RelayDesktop.ps1` and `Setup-Coding.ps1`, then install the pinned, checksum-verified official tunnel binary:

```powershell
.\Setup-RelayTunnel.ps1
.\Start-RelayAnywhere.ps1
```

The defaults use this checkout's `.venv-desktop\Scripts\python.exe`, `tools\cloudflared\cloudflared.exe`, and `.state\anywhere` directory. The launcher verifies the tunnel binary before starting.

For the isolated worktree, reuse the prepared dependencies and verified binary on drive D:

```powershell
.\Start-RelayAnywhere.ps1 `
  -PythonPath 'D:\Project\Relay\.venv-desktop\Scripts\python.exe' `
  -CloudflaredPath 'D:\Project\Relay\tools\cloudflared\cloudflared.exe' `
  -StateDirectory 'D:\Project\Relay\.state\anywhere'
```

This runs the worktree's source while keeping dedicated runtime state on drive D. It does not copy credentials from the original checkout. The default project discovery root is `D:\Project`; use `-Root 'D:\YourProjects'` to change it. Default startup enables desktop, coding, and approved shell work. Use `-NoShell` to disable shell jobs or `-MonitorOnly` to disable those control capabilities. Add `-Check` to validate prerequisites without starting network access. Use `-Port` if the default local port is occupied.

Use `-StateDirectory 'D:\Project\Relay-Anywhere-State'` if you want runtime state outside the checkout. Supply that same directory to the stop script. Keep the state directory private and outside source control.

## Connect Android

1. Install and open the Relay Android APK, or open the tunnel address in your phone browser.
2. On the laptop, open `.state\anywhere\PHONE-CONNECTION.txt` in the checkout used to launch Relay. If you supplied `-StateDirectory`, find the file there instead.
3. Enter the file's HTTPS hub address in the Android app and choose **Connect to hub**.
4. Paste the owner token from that file into Relay's sign-in screen. The token grants owner access; keep the file private and do not upload or commit it.
5. Check that the laptop appears online. Open the Codex or Claude section for coding work, or the separate desktop section for PC control.

The owner token belongs in the sign-in field, never in the URL. A localhost or `127.0.0.1` address on the phone points to the phone itself and will not connect to your laptop.

After restarting the launcher, retrieve the new HTTPS address from the connection file and update it in Android. Keeping the same state directory preserves the hub's owner token and paired device credentials; browser sign-in may still be required again.

## Stop or restart

From the same checkout:

```powershell
.\Stop-RelayAnywhere.ps1
```

For a custom state directory:

```powershell
.\Stop-RelayAnywhere.ps1 -StateDirectory 'D:\Project\Relay-Anywhere-State'
```

The stop script asks the launcher to shut down its hub, agent, and tunnel. Wait for the stopped result before starting again with the original start command. `Ctrl+C` in the launcher terminal also requests shutdown. `Ctrl+Alt+F12` on the PC disables desktop access until its agent restarts; it does not stop the entire hub or coding access.

Runtime status and tunnel diagnostics are in `status.json` and `tunnel.log` inside the state directory. A generated URL alone is not proof of a healthy connection: verify the hub loads, authentication succeeds, and the laptop reports online.

## Desktop behavior across networks

Relay sends authenticated screenshot frames and desktop input through the HTTPS hub. This fallback does not require an incoming router port or a TURN server, but is less smooth than live video and can use substantial bandwidth.

WebRTC live video is a separate connection between the phone and PC. Cloudflare Tunnel does not provide a TURN relay. TURN is not configured by this setup, so live video across different networks is not guaranteed. See [RELAY-DESKTOP.md](RELAY-DESKTOP.md) for `RELAY_ICE_SERVERS` configuration and supported desktop behavior. Only the unlocked primary Windows desktop is supported; Windows sign-in, administrator prompts, and audio are not supported.

Local model authentication and physical Android use over mobile data require verification on your devices. This guide does not claim those checks have passed.

## Longer-term Cloudflare options

A named Cloudflare Tunnel can provide a stable hostname while the laptop continues hosting Relay. Publishing that hostname requires a Cloudflare account and a domain configured on Cloudflare. The current Quick Tunnel does not require either.

Hosting the hub itself on Cloudflare Workers is a separate implementation: the current Python HTTP server, filesystem SQLite storage, and in-memory coordination need adaptation to Workers request handlers and persistent cloud storage. That would let the hub remain available when the laptop is offline, but PC control and laptop coding work would still require the laptop agent to be awake and connected.

Official references: [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [named tunnel setup](https://developers.cloudflare.com/tunnel/get-started/), [Python Workers runtime](https://developers.cloudflare.com/workers/languages/python/how-python-workers-work/), and [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/).
