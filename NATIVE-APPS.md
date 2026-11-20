# Rynlo Windows and Android apps

Your workspace. Anywhere.

## Windows

Download Rynlo-win-Setup.exe from the [latest release](https://github.com/Hrithik028/rynlo-updates/releases/latest), run it, then open Rynlo from the Start menu. Rynlo bundles Python and .NET and requires Microsoft Edge WebView2 Runtime. Existing settings remain in LocalAppData\Relay for upgrade compatibility.

Click Connect. This personal build has your hosted hub prefilled; you can change it. If the Windows app is not signed in, it shows a six-digit number and an Open browser to approve button. In a signed-in hub browser, match the number and choose Approve device. The app signs in and pairs this PC automatically, using only the access checkboxes you selected. No one-time PC pairing code needs to be copied.

The same hub session is reused while valid. Local preview is an advanced option and does not make this PC reachable from your phone. Keep the PC awake and Rynlo running for workspace or PC access. Disconnect stops the PC connection; sign out in the workspace to revoke its hub session.

## Android

Download the Android APK from the [latest release](https://github.com/Hrithik028/rynlo-updates/releases/latest) and install it over the existing app. The APK keeps its package identifier and signing certificate for in-place upgrades. Android 8 or later is required.

Tap Connect. The personal build already contains your hosted hub address; Change workspace address remains available. Approve the matching number in any device already signed in to the same hub. The phone opens its workspace automatically after approval. Scanning a Connect phone QR also remains supported.

Requests expire after five minutes and can only be claimed by the requesting device. Sessions last 12 hours and are reused until expiry. If all sessions have expired, use Computer owner sign-in on the hub once to establish a trusted session, then approve your apps. The owner token is an advanced recovery credential, not a routine phone or PC pairing field.

## Hosted hub

https://relay-personal-hub.hrithik-jadhav.workers.dev

The existing address is unchanged, so saved connections continue to work. Rynlo includes Codex and Claude Code workspaces, Cursor cloud-agent/automation links, saved links across providers, and separate PC access. Optional Cursor agent listing needs CURSOR_API_KEY on the hub; website links use the provider's own sign-in.

These are personal builds: the Windows executable is unsigned and Android uses the existing development signing key. Builds, the packaged runtime, Android signature, and hosted web assets have been verified. Windows dark-theme screens and web light/dark layouts have been visually checked. Physical Android installation and native theme switching on a phone remain unverified.

## Source builds

Use apps/scripts/Build-Windows.ps1 with .NET 9 and the prepared Python desktop/coding environment. Android uses apps/scripts/Build-Android.ps1 with JDK 17, Gradle 8.11.1, platform 35 and build tools 35.0.0. Editable SVG logos and PNG exports are in design/rynlo. Technical package IDs, runtime names and settings paths retain Relay identifiers for compatibility.

## Appearance update

Version 0.7.3 uses consistent light/dark colours, readable disabled controls, and theme-aware hover and focus states. The native frame follows the theme selected in the hub. Windows project discovery also isolates Git from the open control pipe, fixing startup reporting.

## Easy sign-in update

Version 0.7.3 adds matching-number device approval for phones, Windows and browsers. Windows shares the approved session with its embedded WebView using HttpOnly cookies and obtains a one-time pairing code internally. Approval requests are bounded and rate-limited, persist as secret digests, expire after five minutes, and are single-use. Owner rotation invalidates pending requests. Changing hub addresses preserves the existing confirmation and session-clearing boundaries.

Verification: both native builds and Android lint passed; 42 backend tests and seven isolated HTTP checks passed. A local browser completed request, reload while pending, approval and automatic workspace opening. Physical Android installation and Windows-to-production approval remain user-device checks. No production device was approved during automated tests.

## Automatic app updates

Install the updater-enabled Rynlo release once on each device. Use `Rynlo-win-Setup.exe` on Windows and install the new APK over the existing Android app. The Windows installer uses the same app-data folder as the portable build. The Android build keeps the existing application ID and signing certificate. Open the installed Windows app from its new Start menu shortcut.

- Windows checks at launch and every six hours while running. It downloads in the background. When **Restart to update** appears, disconnect if this PC still has an active Rynlo connection, then select the button.
- Android checks when you open the app. It downloads automatically on an unmetered connection. To use mobile data, select **Download app update**. After the download, select **Install update** and approve Android's installer. Android may first ask you to allow installs from Rynlo.

For a full test, install one updater-enabled version and publish a newer version. Check for the new version from both installed apps, accept the updates, and verify that the apps reopen with their saved hub and sign-in. On Android, test over Wi-Fi first. On Windows, try restarting while connected to confirm that Rynlo waits until you disconnect.

The **Build Rynlo app updates** workflow builds both installers from `main`. To enable publishing, initialize the public `Hrithik028/rynlo-updates` repository for release files. In the private source repository, add the scoped feed credential as the Actions secret `NATIVE_RELEASE_TOKEN` and the existing Android signing keystore as the base64-encoded Actions secret `ANDROID_DEBUG_KEYSTORE_B64`. Set the Actions variable `NATIVE_RELEASE_ENABLED` to `true`. The workflow publishes the Windows and Android files together after both builds pass. A change to the web hub can also reach the embedded interface through the separate web deploy workflow.
