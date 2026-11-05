# Relay on Cloudflare Workers

This backend hosts Relay's hub on Cloudflare Workers with a SQLite-backed Durable Object. Your Android app and laptop agent connect to the same HTTPS hub. The laptop still runs Codex, Claude, commands, and desktop capture. It must remain awake and online for those functions.

The Worker uses a stable `workers.dev` address after deployment; a custom domain is optional. This is a separate hub with separate authentication and pairing. Deployment does not import a local hub's projects, task history, owner token, or device credentials.

## Validate and deploy

Use Node.js 22 or newer. In the repository's `cloudflare` directory:

```powershell
npm ci
npm test
npm run check
npx wrangler login
npx wrangler deploy
```

Review the Cloudflare account selected by Wrangler and the Worker name in the configuration before deployment. The first deployment has no owner secret and must reject hub access until one is configured. Do not add a public fallback password to bypass that state.

Generate a cryptographically random owner token with at least 32 random bytes, encoded as base64url. For example, run this privately on your own computer:

```powershell
node -e "console.log(require('node:crypto').randomBytes(40).toString('base64url'))"
npx wrangler secret put RELAY_OWNER_TOKEN
```

Paste the generated token into Wrangler's secret prompt and store a copy in your password manager. Use it only in Relay's sign-in field. Never put it in a URL, `wrangler` configuration, Git, screenshots, or shared logs. Missing or invalid secret configuration fails closed. Changing the secret invalidates the hub's existing owner sessions and pending pairing codes.

Open the HTTPS address printed by deployment and sign in. Use that same address in the Relay Android app's hub field. A localhost address cannot reach the laptop from your phone.

## Pair the laptop

On the hosted hub, open **Computers → Pair a computer** and obtain a one-time pairing code. In the laptop's Relay checkout, prepare optional coding and desktop dependencies with `Setup-Coding.ps1` and `Setup-RelayDesktop.ps1` as needed. Then run:

```powershell
.\.venv-desktop\Scripts\python.exe agent.py `
  --hub https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev `
  --pair YOUR_ONE_TIME_CODE `
  --state .state\cloudflare-agent.json `
  --root 'D:\Project' `
  --allow-coding --allow-desktop --allow-shell
```

Use the actual deployed address. The one-time pairing code is distinct from the owner token. Omit control flags you do not need; approved commands run with the laptop account's existing permissions. Existing Codex/Claude account sign-in stays on the laptop.

After pairing, restart the agent with the same command and state path but omit `--pair YOUR_ONE_TIME_CODE`. Confirm the laptop appears online before starting work. The existing Windows app can also connect to an HTTPS hub through its hosted-hub setup; see [native app instructions](../NATIVE-APPS.md).

For the prepared personal deployment, the repository root also provides foreground start/stop wrappers. They default to `https://relay-personal-hub.hrithik-jadhav.workers.dev` and the already-paired `D:\Project\Relay\.state\cloudflare-tools\agent.json`:

```powershell
.\Start-CloudflareAgent.ps1 -PythonPath 'D:\Project\Relay\.venv-desktop\Scripts\python.exe'
# In another terminal, from the same checkout:
.\Stop-CloudflareAgent.ps1
```

Run these from the repository root, one directory above `cloudflare`. Keep the start terminal open. Override `-Hub`, `-Root`, or `-StateDirectory` for another setup, and give the stop script the same state directory. A custom state directory must contain an `agent.json` paired with that hub. Use `-MonitorOnly` or `-NoShell` to reduce enabled capabilities. The wrappers do not read the owner token or Cloudflare OAuth credentials. Stopping waits for active work to honor agent cancellation; check the launcher before restarting if it is still stopping.

Use the agent from this updated checkout: its HTTP requests identify themselves as `Relay/0.6.2`. The generic Python urllib user agent was rejected by Cloudflare during setup.

## State, desktop, and usage

- This is a single-owner hub. Project/task state and authenticated owner sessions persist in the Durable Object's SQLite storage. Desktop frames, input queues, and live-video signaling stay in memory and disappear when the object restarts. Reopen the viewer if its session ends.
- Screenshot fallback and input travel through authenticated HTTPS endpoints. WebRTC live video is a separate connection and can need a TURN relay on different networks. This deployment does not configure TURN. See [desktop setup](../RELAY-DESKTOP.md) for `RELAY_ICE_SERVERS` and supported controls.
- Workers and Durable Objects have Free-plan usage ceilings. Desktop polling, frames, and frequent task updates can consume substantial requests and CPU. Review usage in Cloudflare; this setup does not promise unlimited or permanently free operation. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
- Stopping the laptop agent ends access to that computer, while the Cloudflare hub remains deployed. Closing the desktop viewer ends its desktop session. To remove the deployed hub, use Cloudflare's dashboard or Wrangler's delete command only when you intend to remove that service; stop your laptop agents first.

Deployment commands and local tests do not establish that Android over mobile data, live desktop input, or model calls have passed. Verify those on your devices after deployment and pairing.

## Local protocol tests

Copy `.dev.vars.example` to `.dev.vars`, set a local-only random owner token, and keep `RELAY_PUBLIC_URL` empty for localhost. Run `npm run dev`. In a second terminal, set `RELAY_TEST_OWNER_TOKEN` to that local token and run `npm run test:http`. The test uses disposable simulated devices and sends no commands to your real laptop. `npm test` covers storage, authentication, approvals, validation, desktop sessions, and static routing.

The updated laptop source sends a Relay client identifier accepted by Cloudflare. Use this worktree's client launcher for the hosted hub; the older packaged Windows 0.6.2 agent has not been rebuilt with that change. The existing Android app can load the hosted web interface.

## Simple workspaces and phone connection

Home lets you choose a project and then open Codex, Claude Code, or Cursor. PC access stays separate. Bots & automations stores named links to existing assistants across providers; links sync through the owner hub and can belong to a project or all workspaces. Links open the provider website with its own sign-in. They do not import private chats or trigger work.

Choose **Connect phone** on an authenticated computer, scan with the phone camera, and choose the Android app or browser. Request access on the phone, then compare the six-digit code and approve it on the computer. Invites expire after five minutes, bind to one requesting device, are single-use, and require the creating owner session to remain valid. Only invitation/client digests are stored. The phone receives an HttpOnly owner session lasting 12 hours; the owner token is never in the QR. This is full owner access, not project-scoped delegation.

The Android 0.7.0 app accepts validated `relay://connect` invitations and asks before switching hubs. It uses the same signing certificate as 0.6.2 and installs as an update. No camera permission is needed: use the system camera to scan. The older Android app can still load the updated UI but needs 0.7.0 for invitation deep links. The Python localhost hub retains manual sign-in; approved QR pairing and synced saved links are Cloudflare features.

A checkout must prepare its ignored APK asset before deployment:

```powershell
.\Prepare-PhoneDownload.ps1 -ApkPath 'D:\Project\Relay\work\releases\0.7.0\relay-android-0.7.0-debug.apk'
```

`npm run check` and `npm run deploy` verify the APK against `web/downloads/android-release.json`. QR codes are generated locally with the vendored MIT encoder. The APK is public; workspace APIs require authentication.

## Cursor cloud agents

The Cursor workspace opens existing cloud agents and automations using the user's Cursor website account. A saved URL can point straight to an individual agent or automation. Optional agent listing inside Relay uses the official `GET https://api.cursor.com/v1/agents` API, including pagination. Configure `CURSOR_API_KEY` with `wrangler secret put CURSOR_API_KEY`; never commit it or put it into a saved URL. No key is required for the website links. Cursor automation management stays on Cursor; Relay does not claim an automation import API or run bots automatically.

References: https://cursor.com/docs/cloud-agent/api/endpoints and https://cursor.com/docs/cloud-agent/automations.
