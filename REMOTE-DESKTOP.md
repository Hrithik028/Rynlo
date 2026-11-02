# Remote desktop from your phone

Relay now has **Remote desktop** in its navigation, a separate connection for each computer, automatic RustDesk ID detection, a phone connection guide, native app handoff, and optional authenticated HTTPS gateways.

Actual screen, mouse, and keyboard control happens in the RustDesk phone app. This implementation does not stream a desktop canvas inside Relay's browser tab. The native app was chosen to support Windows Home without an RDP host or a paid browser gateway.

## One-time PC setup

The verified official Windows client and installer are in tools\rustdesk. They are excluded from Git and Docker build context. SHA-256 and publisher verification records sit beside the downloads.

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
.\Setup-Desktop.ps1
~~~

The setup script downloads the official release, verifies its published SHA-256 digest and valid PURSLANE publisher signature, and requests client launch. If Windows does not keep the client open, double-click the verified EXE directly.

For unattended access after logout or restart, install the official MSI as a Windows service. The installer is already downloaded. You must approve Windows administrator consent. The documented installation command keeps the program in the project tools folder:

~~~powershell
msiexec /i "D:\Project\Relay\tools\rustdesk\rustdesk-1.5.0-x86_64.msi" INSTALLFOLDER="D:\Project\Relay\tools\RustDesk" INSTALLPRINTER=N CREATEDESKTOPSHORTCUTS=N
~~~

Windows service installation can require administrator rights and writes Windows service/configuration records outside the source folder. It has not been silently enabled by Relay.

Open RustDesk and wait for its Ready/network indicator. Set a strong permanent password in **Settings → Security** yourself, then keep it private. Relay never reads, stores, sends, or embeds this password in a URL. The PC must remain awake and online.

Official instructions: [Unattended access](https://rustdesk.com/blog/rustdesk-unattended-access-setup/), [Windows MSI options](https://rustdesk.com/docs/en/client/windows/msi/), [Portable elevation limits](https://rustdesk.com/docs/en/client/windows/windows-portable-elevation/).

## Start your existing Relay workspace

~~~powershell
Set-Location -LiteralPath 'D:\Project\Relay'
.\Start-Workspace.ps1
~~~

This starts the hub and existing paired agent in hidden background processes, then requests RustDesk launch. It uses work\preview-state and work\preview-agent.json to reopen the workspace already paired during development. Agent file locking prevents duplicate agents from executing tasks.

You can instead run the components in separate terminals:

~~~powershell
python hub.py --state work\preview-state
~~~

~~~powershell
python agent.py --hub http://127.0.0.1:8787 --state work\preview-agent.json --root 'D:\Project' --allow-shell
~~~

Sign in at http://127.0.0.1:8787/#desktop. Retrieve its owner token locally with:

~~~powershell
python hub.py --state work\preview-state --show-token
~~~

Under **Remote desktop → Settings**, select RustDesk, use the detected ID (or type the PC's displayed ID), enable the connection entry, and save. The agent can take up to thirty seconds to refresh RustDesk metadata. If the binary is installed elsewhere, add --rustdesk-exe with its executable path when starting the agent.

**Client running** only means the agent saw its local process. A stored ID, a saved connection, or a running client does not prove internet reachability or successful authentication.

## Phone setup

- Android: install from the [official RustDesk release](https://github.com/rustdesk/rustdesk/releases/latest). Choose the appropriate Android APK. Do not use an unrelated app with a similar name.
- iPhone/iPad: [official RustDesk App Store entry](https://apps.apple.com/app/rustdesk-remote-desktop/id1581225015).

Open the phone app, enter this PC's RustDesk ID, and authenticate using the password set on the PC. If both devices are present, you can also use an attended connection with approval on the PC. Switch off phone Wi-Fi and use mobile data to verify screen display, mouse/touch input, and keyboard input across networks.

If the Relay dashboard is reachable on the phone, **Connect from phone → Open in RustDesk** opens a password-free deep link. If the browser cannot hand off to the installed app, use **Copy PC ID** and paste the ID manually.

The phone only acts as a controller; Android host screen-capture/accessibility setup is unnecessary for this use.

## Different networks and dashboard hosting

RustDesk's public rendezvous/relay network handles desktop connections independently of Relay. You do not need to expose Windows RDP/VNC ports or share a Wi-Fi network. You can use the phone's saved RustDesk connection even while the Relay dashboard is only reachable locally.

To access the **Relay dashboard itself** from another network, activate one of the HTTPS hub/tunnel options in README.md. That remains separate from the desktop connection. This development session did not publish the dashboard or create a public tunnel.

For a self-hosted RustDesk server, configure the same server and key in both official RustDesk clients. Relay launches the ID in the client and does not manage server keys or desktop authentication. [Client configuration](https://rustdesk.com/docs/en/self-host/client-configuration/).

## Existing browser gateway option

Each computer can alternatively use an authenticated HTTPS gateway, such as an existing Guacamole installation. Enter that URL under its desktop settings. URLs containing credentials, queries, fragments, or non-HTTPS schemes are rejected. Gateway installation and authentication are separate.

The older RELAY_DESKTOP_URL environment variable remains a fallback for existing configurations. Per-device settings override it.

## Access and revocation

All device IDs and connection settings require the authenticated Relay owner. Device agents can report their own observed metadata but cannot enable owner connection entries. No desktop passwords are accepted by the settings endpoint, even accidentally.

Disabling a connection or revoking a Relay agent **does not revoke RustDesk access**. To revoke actual remote control, stop/disable RustDesk or change its credentials in RustDesk. Logging out of Relay does not terminate an existing RustDesk session.

## Verification

The automated suite covers unauthorized settings/launch requests, credential rejection, malformed URLs/IDs, per-device isolation, persistence, revocation, observed presence expiry, and the rule that the probe never invokes --password.

A real phone on a separate network is still needed to verify the final screen/input session. Phone app installation, password entry, and Windows administrator consent must be completed by you.
