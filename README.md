# Rynlo

**Your workspace. Anywhere.**

Rynlo is a private, single-owner control room for projects on your computers. Open it from a phone or another browser to discover projects, review tasks, run commands, and use your provider accounts.

Your phone and laptop do **not** need to share a network. The computer agent connects outward to an HTTPS hub over the internet.

## Windows and Android apps

The current personal-test build is **0.7.1**. The current Android APK is available from the hosted hub’s Connect phone panel. Windows and Android packages are also built locally; older GitHub Releases may still use the Relay name. Extract the whole Windows ZIP before opening `Rynlo.exe`; install the APK on Android 8 or newer.

See [NATIVE-APPS.md](NATIVE-APPS.md) for setup, build instructions, and limitations. Windows works locally now. Phone-to-PC access across networks requires the same HTTPS hub in both apps; Cloudflare Workers hosting is available in [cloudflare/README.md](cloudflare/README.md). The optional temporary Tunnel setup remains in [ANYWHERE-SETUP.md](ANYWHERE-SETUP.md). The Windows build is unsigned, and the Android APK uses a local development signing key. Physical Android and cross-network verification remain pending.

## Available in this version

- Mobile and desktop dashboard with real computer presence, project discovery, and activity.
- One-time device pairing, expiring owner sessions, device revocation, and persistent SQLite task history.
- Approved PowerShell/shell jobs, live output, timeouts, and cancellation.
- Dedicated Codex and Claude Code workspaces: project-scoped saved sessions, history, new or branched instructions, output, cancellation, and supported tool approvals.
- Separate OpenAI and Anthropic API text requests. Gemini is deferred in the interface.
- GitHub repository inventory, including private repositories your token permits.
- Render service inventory and approved deploy requests.
- Integrated Rynlo desktop: WebRTC live video, screenshot fallback, touch/keyboard control, fullscreen and phone installation support.
- Optional external connections through RustDesk or an existing HTTPS gateway.

Coding sessions are accessed through the local Codex app-server and the official Claude Agent SDK, using the computer’s existing account. They are distinct from API-key text requests. Only sessions for a selected discovered project are listed. Continuing a saved session creates a new branch with its context, preserving the original chat. It does not steer an already-running desktop chat. Local sign-in, live model access and hosting still require verification on your accounts.

## Our own remote desktop

Read [RELAY-DESKTOP.md](RELAY-DESKTOP.md) for local setup, phone access, the security model, and the limits of this preview. Enable it explicitly with Start-Desktop.ps1 or --allow-desktop. Actual Windows capture and browser live video are verified locally. Real input and phone/mobile-data testing are still required.

## Run locally on Windows

Python 3.11+ is required. The hub and screenshot fallback need no pip or npm dependencies. Live video uses the pinned optional packages in requirements-desktop.txt.

In PowerShell:

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
python hub.py
~~~

Leave that terminal running and open **http://127.0.0.1:8787**.

In a second terminal:

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
python hub.py --show-token
~~~

Paste the owner token into the sign-in screen. Keep it private. The token and database are stored in the ignored .state directory.

Start-Relay.ps1 is an optional wrapper:

~~~powershell
.\Start-Relay.ps1
.\Start-Relay.ps1 -ShowToken
~~~

If script policy prevents running the wrapper, use the Python commands above.

### Current review session

The development preview uses **work\preview-state**, separate from the default .state directory. Retrieve its token with:

~~~powershell
python hub.py --state work\preview-state --show-token
~~~

Its temporary review agent discovers D:\Project. Preview processes are session-only. Restart them in separate terminals with:

~~~powershell
python hub.py --state work\preview-state
~~~

~~~powershell
python agent.py --hub http://127.0.0.1:8787 --state work\preview-agent.json --root 'D:\Project' --allow-shell
~~~

## Pair a computer

1. Open **Computers → Pair a computer**.
2. Copy the generated command and run it from a copy of the Relay folder on that computer.
3. Replace the root path with your projects folder. Repeat --root for additional folders.
4. Include --allow-shell for approved command execution; omit it for monitoring only.
5. Keep the agent running.

~~~powershell
python agent.py --hub https://relay.example.com --pair YOUR_ONE_TIME_CODE --root 'D:\Project' --allow-shell
~~~

Pairing codes expire after ten minutes and work once. Device credentials are stored in .state\agent.json. Run one agent process per state file. To reconnect, run the same command without --pair.

Discovery checks selected roots and up to two child levels for Git, JavaScript, Python, Rust, or Go project markers. It reports names, paths, readable Git branch/change counts, and last-seen times. It is a project inventory, not evidence that every listed project is currently running.

Selected roots constrain discovery and the initial command directory. **They are not an OS sandbox:** approved commands have the agent account's existing file and system permissions. A dedicated OS account can limit those permissions.

Presence is reported every eight seconds; a computer appears offline after forty seconds without a heartbeat. Project discovery refreshes approximately every minute. Commands are serial per computer, have 10–600 second timeouts, and retain up to 100,000 characters of output. Run persistent services outside this command runner.

## Tasks and decisions

Create an instruction in Codex/Claude, a command under PC access, or an API/deployment task. Select **Send for review**, inspect its payload in **Approvals**, and approve or reject. Open **View details** for status, output, supported tool permission prompts, and cancellation. Session listings and history reads queue immediately without a model call.

No task executes before approval. Waiting tasks expire after fifteen minutes. Device claims are atomic; commands are never automatically replayed after a disconnect. If a crash leaves the execution outcome unknown, inspect the computer before resubmitting.

Computer cancellation requires a connected agent. Windows uses a Job Object where available, with direct process termination as a fallback. Child-process termination is not guaranteed if the OS denies Job Object assignment. Provider requests already sent cannot be recalled. Render task success records acceptance of a deploy request; check Render for eventual deployment health.

## Provider setup

Set variables in the **hub's** environment, then restart it. Browser storage does not hold provider keys. Existing desktop subscriptions/sessions are not imported.

| Provider | Credential variable | Optional default model | Behavior |
| --- | --- | --- | --- |
| OpenAI | OPENAI_API_KEY | OPENAI_MODEL | Responses API text request |
| Anthropic | ANTHROPIC_API_KEY | ANTHROPIC_MODEL | Messages API text request |
| Gemini | GEMINI_API_KEY | GEMINI_MODEL | GenerateContent text request |
| GitHub | GITHUB_TOKEN | — | Read repository inventory and open links |
| Render | RENDER_API_KEY | — | Read services and approve deploy requests |

~~~powershell
$env:OPENAI_API_KEY = 'your-private-key'
$env:OPENAI_MODEL = 'a-model-id-available-to-your-account'
python hub.py
~~~

Choose model IDs from your provider account. Override the default per task if needed. Requests cap output at 2,048 tokens. Provider requests may be billed and transmit the text you enter; source files are not automatically attached.

Use a GitHub token with metadata access to the repositories you want to list. This version does not modify repositories, merge PRs, or dispatch workflows. Use a Render key for the relevant workspace. Inventory reads up to twenty pages of one hundred resources. A configured key is not proof of working access; a successful refresh/request verifies it. Inventory caches are in memory and require refreshing after restarting the hub.

Keys are not returned by the dashboard API. Commands, prompts, output, project paths, and activity **are stored in the hub database**. Restrict the state directory using OS permissions; keep it out of public repositories. The owner-token file is not encrypted by the app. Rotate it by stopping the hub, replacing its contents with a new random token, and restarting. Restarting also clears owner sessions.

Official adapter references:

- [OpenAI text generation](https://developers.openai.com/api/docs/guides/text)
- [Anthropic authentication](https://platform.claude.com/docs/en/manage-claude/authentication)
- [Gemini GenerateContent](https://ai.google.dev/api/generate-content)
- [GitHub repositories API](https://docs.github.com/en/rest/repos/repos)
- [Render trigger deploy](https://api-docs.render.com/reference/create-deploy)

## Option A: laptop hub with an HTTPS tunnel

The laptop, hub, tunnel, and agent stay running. Devices can use different internet networks, but a sleeping/offline laptop cannot run its jobs.

For persistent Cloudflare Tunnel hosting, use your Cloudflare account, domain, and official cloudflared client. Follow the [official tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) to publish a hostname such as relay.example.com and route it to http://127.0.0.1:8787. Tunnel connections originate inside your network, so inbound router port forwarding is unnecessary.

Before starting the hub behind that tunnel:

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
$env:RELAY_PUBLIC_URL = 'https://relay.example.com'
python hub.py
~~~

Sign in at the HTTPS hostname and generate pairing commands there. Same-computer agents can continue using http://127.0.0.1:8787; other computers use the HTTPS hostname.

Cloudflare Access adds separate identity checks. Agent API calls would also need machine authentication. This starter does not implement Access service-token headers, so do not place an interactive Access login in front of agent endpoints without adding that integration. Relay still requires its own owner/device authentication.

Quick Tunnels provide short-lived test hostnames; set RELAY_PUBLIC_URL to the returned HTTPS origin and restart the hub. The URL changes across tunnel restarts. Use a named tunnel for a durable installation.

No tunnel has been created or exposed during this development session.

## Option B: always-on cloud hub

The cloud hub can stay available while your laptop is off. Cloud provider tasks can run independently; laptop commands still require its agent online.

Prepared files:

- Dockerfile: non-root Python container with persistent /data.
- compose.yaml: hub with a loopback-only host port.
- compose.cloud.yaml: Caddy gateway on ports 80/443.
- Caddyfile: HTTPS reverse proxy.
- .env.example: hostname and optional provider variables.

Use a Linux VPS with Docker Compose, a domain pointing to the server, and ports 80/443 available to the gateway. Port 8787 stays bound to loopback.

Copy only app source/configuration to the server. Exclude .state, work, and local credentials.

~~~sh
cp .env.example .env
# Edit .env: set RELAY_DOMAIN and its matching HTTPS RELAY_PUBLIC_URL.
# Add only the provider credentials you need.
docker compose --env-file .env -f compose.yaml -f compose.cloud.yaml config --quiet
docker compose --env-file .env -f compose.yaml -f compose.cloud.yaml up -d --build
docker compose exec hub python hub.py --state /data --show-token
~~~

Sign in at the domain and pair computers using that HTTPS origin. Caddy obtains and renews certificates when domain/network requirements are met. The included volume preserves state across restarts. Back it up privately.

The same container can run on another host with HTTPS ingress, persistent /data, and RELAY_PUBLIC_URL set to the exact HTTPS origin. Run **one hub instance** per state volume. SQLite state snapshots and in-memory sessions are intended for a personal hub, not multiple replicas.

To use the base Compose file behind an existing HTTPS tunnel/proxy:

~~~sh
docker compose --env-file .env up -d --build
~~~

Route your existing gateway to the loopback port.

References: [Compose merging](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/), [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https).

Compose configurations were validated. The container was not built or run: Docker Desktop's engine was stopped. No cloud resources or billable services were created.

## Integrated desktop and optional alternatives

Use **PC access → Desktop** for Relay’s own browser viewer. RustDesk is optional; it is not required for the integrated viewer. See RELAY-DESKTOP.md for the built-in connection and REMOTE-DESKTOP.md only for legacy external alternatives.


## Verification

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
python -m unittest discover -s tests -v
python -m py_compile hub.py agent.py desktop.py
node --check web/app.js
node --check web/desktop.js
docker compose --env-file .env.example -f compose.yaml -f compose.cloud.yaml config --quiet
~~~

Tests cover owner authentication, cookies, logout, origins/hosts, pairing expiry/reuse, device isolation/revocation, approval/claim rules, expired/rejected tasks, provider payloads (mocked), deploy approval (mocked), scope checks, restart persistence, and actual command execution/cancellation through the agent.

No paid provider requests are made in tests. Provider credentials, cross-network reachability, container startup, and the desktop gateway require verification after hosting is selected.

## Source map

- hub.py: HTTP API, authentication, persistence, decisions, provider adapters.
- agent.py: outbound connection, discovery, execution.
- web/: responsive browser app.
- tests/test_relay.py: integration and authorization checks.
- Start-Relay.ps1: optional local launcher.
- work/: ignored review state and development files.

All app development lives in **D:\Project\Relay**.


## Separate workspaces

- **AI workspaces** contains Codex and Claude Code. Coding sessions and results stay scoped by tool; choose a project to browse its sessions. OpenAI API requests and Claude API requests remain separate. Gemini is deferred.
- **PC access** contains Desktop, Computers, and Commands. PC commands have their own history and creation form.
- **Shared workspace** contains Projects, Approvals, All activity, and repository/hosting Connections. The overview links to both use cases. On phones, the bottom navigation has Home, AI work, PC access, and Workspace.

All requests retain the existing approval requirement. The coding adapter uses local tool accounts. It does not add credentials or public hosting.


## Connect Codex and Claude Code

Run `Setup-Coding.ps1` once, then `Start-Coding.ps1`. The latter starts a local hub if needed and a coding-enabled agent, with desktop and shell control disabled. Stop a running agent before switching launch modes. To enable coding together with the desktop, run `Start-Desktop.ps1 -AllowCoding`.

The setup installs the pinned official Claude Agent SDK (including its CLI) into `.venv-desktop`. Codex must already be installed and available on PATH. Sign in on the PC with `codex login`; sign in to the bundled Claude CLI with `.\.venv-desktop\Scripts\python.exe coding_claude.py --login`. Setup does not sign you in, send prompts, or publish the hub.

From AI workspaces, open Codex or Claude, select a project, and choose **Refresh sessions**. Open **Read history** or **Continue in new branch**. To start fresh, use **New instruction**. Review and approve the instruction; supported permission requests appear in task details and the shared Approvals page. Only approval for this single request is supported, never persistent blanket approval.

- Codex runs in workspace-write with on-request approvals. Additional permission grants and other interactive dialogs are declined or returned as unsupported; handle those on the PC. Tool prompts too large to display completely are declined.
- Claude uses default permissions and loads existing user/project/local policy. Requests delivered through its permission callback are relayed; preconfigured policies still apply. Its question tool is declined with instructions to ask in the response instead.
- These coding tools use your OS account and provider account. Selected roots constrain which projects Relay offers and checks, but they are not an OS sandbox for Claude or its configured tools. Code and prompts may be sent to the chosen model provider. Use a dedicated OS account if you need stronger isolation.
- One coding/shell job runs at a time per computer. Cancellation terminates Relay’s owned tool process; finished edits are not rolled back. Lost claims and crashes are never automatically replayed.
- Session history and output requested in Relay are stored in its private hub database. Credentials stay local. Listings are capped at 100 sessions; Codex history at the latest 20 turns, Claude history at the first 100 messages.

The SDK installation and session protocol checks do not prove signed-in inference. A successful account-backed instruction remains required before calling provider execution verified.

## Android and hosting handoff

Both hosting choices remain prepared, with no public endpoint created, as requested on 31 October 2026. See ANDROID-SETUP.md for the final HTTPS and Android checklist. `127.0.0.1` on your phone points to the phone itself; it cannot reach your laptop. Different-network access needs one of the prepared HTTPS options to be activated first.

Coding interface references: [Codex app-server](https://developers.openai.com/codex/app-server), [Claude Agent SDK Python](https://code.claude.com/docs/en/agent-sdk/python), and [Claude permission handling](https://code.claude.com/docs/en/agent-sdk/permissions).

## Rynlo identity

The app is now Rynlo. Editable logo assets are in [design/rynlo](design/rynlo). Existing Relay package identifiers, settings directories, protocols and hub URLs remain compatible so an update preserves connections.
