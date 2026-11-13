# QR-first sign-in follow-up — 2026-11-06

Live version: `a98de2d6-5913-46ff-980d-8a8c72e0167b`.

- Phone login now leads with laptop QR/approval instructions. Manual owner-token sign-in is collapsed under Computer owner sign-in · advanced. The existing APK loads this hosted update on Reload; native setup and authentication permissions are unchanged.
- UI regression checks passed. Isolated 390px preview verified the default instructions, manual-sign-in expansion and QR invitation handoff to Connect this phone. No real phone approval was performed. Live HTML, CSS and JavaScript match the reviewed local assets.

# Rynlo appearance update — 2026-11-06

Live version: `1e2fd9d6-c8b3-4a0c-b28f-0de5d9aa337d`.

- Version 0.7.2 aligns web, Windows and Android light/dark palettes, input borders, disabled controls, hover states and focus colours. Native frames follow the trusted hub theme without adding a JavaScript bridge.
- Follow-up Windows layout repair: full redraw on resize for custom cards/diagram/buttons; inherited layout-panel backgrounds; content-sized responsive cards; full-width sidebar actions; native window/scrollbar theming. Final build passed and normal/maximized Windows views were inspected. Narrow stacked-card layout is implemented but was not visually confirmed. This follow-up is a local Windows package update, not a new hosted or GitHub release.
- Windows publish and packaged runtime self-test passed. Dark Windows screens and desktop/phone web layouts were visually checked. Physical Android installation and native phone theme switching remain unverified.
- Android build and lint passed; versionCode 6 retains the existing signing certificate. Hosted APK SHA-256: `93ddfea629ee69cc6f2d8aeddb1d2492c37b78aa4aceb64fd5319b4f551f3d1d` (27,095 bytes). Live CSS and APK match local artifacts; installation links now target 0.7.2.
- UI regression checks and 38 Workers tests passed; the four phone/download tests passed again after the version update. Windows startup now prevents Git from inheriting the control pipe; its regression is included in 18 passing relay integration tests.
- Windows 0.7.2 is installed locally. End-to-end laptop reconnection was not confirmed during this visual review. Existing credentials, sessions and package identifiers are preserved.

## Previous verification

# Rynlo identity release — 2026-11-05

Live version: `cdf480ca-e328-4ae2-b9ef-171ad2e20a25`.

- App renamed Rynlo with tagline Your workspace. Anywhere. New original vector mark applied to web navigation, favicon/PWA icons, Android launcher and headers, Windows header and executable icon. Editable SVG and PNG exports are in design/rynlo.
- Android 0.7.1 (versionCode 5) build and lint passed. APK metadata reports Rynlo; app.relay.mobile and the prior signing certificate are retained for in-place updates. APK SHA-256: `34bd466cbbb756f397f53cfdb9d4d4abcba888009036876c31d0333a3c640307`.
- Windows .NET publish succeeded; Rynlo.exe reports product Rynlo, version 0.7.1. Seven-size ICO validated. Packaged runtime self-test passed (web assets, coding SDK/CLI, and video codecs).
- 38 backend tests and UI regressions passed. Live title, web manifest, SVG icon and downloaded APK hash verified. Hosted UI visually checked. Native device visual checks remain unperformed for this build.
- Existing URLs, sessions, package IDs, API headers, local settings and connection scheme are unchanged. Release artifacts live in D:/Project/Relay/work/releases/0.7.1 and stay outside Git.

## Previous verification

# Simple workspace release — 2026-11-05

Live version: `82eea127-5aa8-436a-b9db-225673bfa674` at https://relay-personal-hub.hrithik-jadhav.workers.dev.

- 38 Workers tests passed, including owner-approved single-use phone invitations, expiry/rejection/rotation, cross-origin checks, saved-link validation/persistence, and sanitized Cursor API responses.
- UI regression checks passed for escaping, provider routes, workspace filters, and existing task behaviour. Home, Cursor, and saving an automation link checked in the browser. Phone-width layout had no horizontal overflow.
- Android 0.7.0 build and lint passed (0 errors; 2 localization warnings). 16 hub-boundary and 13 invitation-link validation checks passed. The certificate SHA-256 matches 0.6.2, with a higher version code for updates.
- Live HTTPS checks passed: approve a simulated phone, issue its cookie, reject invitation replay, share/remove a saved automation link, and verify the downloaded APK hash. Test sessions were signed out and the temporary link removed.
- APK SHA-256: `65d2f879539045a27f76a7079820ee8b21e6b8bb588ae058eed7a8ba0851f973`; size 25,319 bytes.
- Applied the existing deployment with immediate Durable Object code update after observing Cloudflare's default deferred transition. No database migration or state reset.
- Cursor API key is not configured. Website agent/automation links work with the user's Cursor sign-in; optional in-Relay listing has mock contract coverage but no live account test. Other provider bots are saved links, not imported histories or automatically executed jobs.
- Physical Android camera/deep-link installation remains a user-device check. The Python local hub retains manual token sign-in; QR approval and synced saved links use the Cloudflare backend.

## Previous release verification

# Cloudflare delivery verification — 2026-11-03

Deployed hub: https://relay-personal-hub.hrithik-jadhav.workers.dev
Worker: relay-personal-hub
Version: 164e96ef-5868-4374-9eb6-3315cffe3d1e

- Python suite: 98 tests, one skipped. Targeted tunnel tests rerun after idempotent ACL fix: 12 passed.
- Workers unit suite: 33 passed (16 hub/persistence, 11 desktop/PNG, 2 static routing, 4 phone QR/download).
- Cloudflare local runtime: seven HTTP protocol checks passed with simulated devices.
- Live HTTPS: health 200, unauthorized API 401, foreign origin 403, owner cookie Secure/HttpOnly/SameSite, logout revocation verified.
- Real laptop paired; online presence and project discovery verified in hosted UI.
- Real desktop screenshot fallback arrived in hosted viewer; viewer controls became available. Session stopped after verification. No real input injected.
- Graceful laptop client stop and restart verified. Hosted hub remains independent of client.
- Live WebRTC video unavailable in this connection; TURN is not configured.
- Physical Android over mobile data and actual model calls remain user-device checks.
- Owner/device/OAuth credentials stored under private ACLs on D, outside source control. No token in URLs.
- No paid-plan upgrade was requested or performed. Usage remains subject to Cloudflare account quotas.

The implementation was developed in a separate worktree. Runtime state, credentials, dependencies, and local handoff scripts remain outside source control.

- Phone QR panel verified at desktop and phone sizes. Both codes decode to public links without credentials. The live Android download matches the original release SHA-256.
