# Rynlo account preview

This local implementation adds email/password sign-up, sign-in, workspace creation,
workspace switching, and sign-out. The user does not enter an owner token or configure
Cloudflare. It is a working preview with persisted local test accounts, not a published
account service. The existing personal hub deployment remains unchanged.

## Run locally

From `cloudflare`, with dependencies installed:

```sh
node node_modules/wrangler/bin/wrangler.js dev --local --config wrangler.accounts-preview.jsonc --ip 127.0.0.1 --port 8796
node --test tests/*.test.js tests/*.test.mjs
node tests/accounts-http-smoke.mjs
```

Open http://127.0.0.1:8796. Use a test email and a password of 15–128 characters.
Create an account, name the workspace, and open it. Use the workspace menu to create
another workspace or sign out. Sign in on another browser with the same account to
see the same workspaces. Each browser session remembers its selected workspace.

## Code and boundaries

- `src/accounts.js`: SQLite account, workspace, rate-limit and session records in
  AccountDirectory. Passwords use random salts and PBKDF2-HMAC-SHA256 with 600,000
  iterations. Passwords and raw account cookies are not stored. Sessions expire
  after 12 hours and are revoked on sign-out. Cookies are HttpOnly, SameSite=Strict,
  and Secure on HTTPS. HTTPS and same-origin checks are shared in `src/http.js`.
- `src/index.js`: account mode routes APIs through AccountDirectory. Membership
  determines the workspace Durable Object; request-supplied workspace IDs cannot
  select another user's data. Internal hub access needs a signed server ticket.
- Each workspace has its own Hub storage. Workspace Hubs do not receive the
  operator's provider credentials. Mutations carry the workspace ID displayed by
  the browser and fail if the session switched workspaces in another tab.
- `web/accounts.js`: account entry forms, first-workspace setup, workspace menu,
  and session restoration. `app.js` waits for account initialization and discards
  old refresh responses after an account/workspace change. `simple.js` labels
  discovered folders as projects to distinguish them from account workspaces.
- The default personal-hub config has no account-mode flag. Existing token and
  device-approval flows remain available there. The Python local hub serves the
  account script but retains its existing authentication behavior.

Password hashing reference: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
Runtime reference: [Cloudflare node:crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/).

## Before a public service

Account mode currently rejects non-loopback hostnames. Email ownership verification,
password recovery, abuse controls suitable for public registration, operational
monitoring, and production auth review are still required. There is no public account
signup service or email sender configured. The single account-directory object is a
preview design, not a claim of production-scale throughput.

PC pairing, agent traffic, remote desktop, QR joins, and provider credential setup
are deliberately unavailable in account mode until their permission and credential
flows are adapted to account/workspace boundaries. The existing personal hub retains
those features. This preview does not migrate its devices or data. Native Windows
and Android installers have not been rebuilt or published for account mode.

The HTTP smoke test creates disposable example.test accounts and test links in the
local database. Never run it against a real service. Account preview configuration
contains a public test fixture only; use a separate production configuration and real
operator secrets when the public service is ready.
