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
