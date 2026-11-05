# Rynlo 0.7.1

Your workspace. Anywhere.

## Windows

Extract the entire rynlo-windows-x64-0.7.1.zip, then open Rynlo.exe. Keep the runtime folder and DLLs beside it. The portable app bundles Python and .NET; it requires Microsoft Edge WebView2 Runtime. Existing settings remain in LocalAppData\Relay for upgrade compatibility.

Choose the same hosted hub as your phone, select your project directory and desired access, and connect. Pair a new computer using the one-time code under More & settings > Computers in the hub. Local preview mode remains available, but does not expose this PC to the internet. Keep the computer awake while using local tools or PC access. Close the app or Disconnect to stop its connection.

## Android

Install rynlo-android-0.7.1.apk over the existing app. Its app name and icon become Rynlo; its package identifier and signing certificate are unchanged. Android 8 or later is required.

Open the hub on your signed-in computer and select Connect phone. Scan using your phone camera, choose Open in Rynlo Android app, and request access. Approve the matching six-digit code on the computer. The code expires in five minutes and is single-use; the signed-in session lasts 12 hours. Manual HTTPS hub entry and owner-token sign-in are still available.

## Hosted hub

https://relay-personal-hub.hrithik-jadhav.workers.dev

The existing address is unchanged, so saved connections continue to work. Rynlo includes Codex and Claude Code workspaces, Cursor cloud-agent/automation links, saved links across providers, and separate PC access. Optional Cursor agent listing needs CURSOR_API_KEY on the hub; website links use the provider's own sign-in.

These are personal builds: the Windows executable is unsigned and Android uses the existing development signing key. Builds, the packaged runtime, Android signature, and hosted web assets have been verified. Physical Android installation and Windows native visual inspection have not been performed for this release.

## Source builds

Use apps/scripts/Build-Windows.ps1 with .NET 9 and the prepared Python desktop/coding environment. Android uses apps/scripts/Build-Android.ps1 with JDK 17, Gradle 8.11.1, platform 35 and build tools 35.0.0. Editable SVG logos and PNG exports are in design/rynlo. Technical package IDs, runtime names and settings paths retain Relay identifiers for compatibility.
