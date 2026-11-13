# Cursor access in Rynlo

Local implementation, not deployed or packaged. On 2026-11-11 the user connected successfully; an authenticated live chat-list request returned HTTP 200 with zero cloud chats and no next page.

## Use

1. Open Cursor in Rynlo and choose **Connect Cursor**.
2. Create a user API key at https://cursor.com/dashboard/api. Enter it in Rynlo's password field, not in a chat.
3. Choose **Load my chats**, then **Read chat**. A follow-up is shown for review before **Send to Cursor** starts a new run on the existing agent.
4. In **Automations**, choose **Add existing automation** and paste an individual `https://cursor.com/automations/<uuid>` page link. **View details** reads the automation's enabled state, triggers and instructions. Running, editing and schedule management open Cursor's website.

This accesses Cursor cloud agents, not chats that exist only inside the local Cursor editor. Automations are added by link; automatic discovery of every automation is not implemented. No automation or message is sent merely by connecting, loading chats or reading details.

## Code

- `cloudflare/src/cursor.js`: fixed-destination provider requests; Cloud Agents v1 listing/follow-ups and documented v0 conversation history; read-only automation API from Cursor's official Terraform provider.
- `cloudflare/src/hub.js`, `index.js`, `workspace.js`: owner-authenticated routes, encrypted connection persistence, safe connection status, and compatibility with existing agent listing.
- `web/cursor.js`, `simple.js`, `style.css`, `index.html`: separate Chats/Automations views, connection form, escaped conversation display and reviewed instructions.
- Cursor keys are checked using `/v0/me`, then sealed with AES-256-GCM using a key derived from the hub's strong owner secret. No key in browser storage, URL, state snapshots or source control. Key replacement failure preserves the previous connection. Disconnect removes the stored key and disables any environment-key fallback. Rotating the hub owner secret clears the saved connection.
- Automation token exchange is short-lived and kept in request memory. Provider responses are bounded; only selected fields are returned. Webhook secrets, deploy keys and provider exception bodies are not forwarded.
- Existing owner-session, CSRF and workspace-isolation checks apply. All paired owner devices share this personal hub's Cursor connection, as stated in the setup form.

## Verification

- 54 Workers tests pass, including nine Cursor tests for encryption, persistence, rotation, cancellation races, auth/CSRF, approved prompts, bounded responses, secret filtering, rejected chat identifiers and workspace isolation.
- Presentation tests and Cursor UI tests pass: escaped messages, explicit review before sending, duplicate-click prevention, key field clearing and closed-dialog response handling.
- Wrangler dry-run build passed; no deployment performed.
- Local preview uses a unique private owner credential outside Git, not the public automated-test fixture credential.
- Connected preview inspected in the in-app browser: Load my chats completes and displays the empty cloud-chat state. The live account returned zero chats, so real conversation history remains unverified. Real follow-ups, automation details and physical Android behaviour also remain unverified. No paid agent run was launched.
- Actual Workers runtime smoke test passes: connection, encrypted persistence, listing, history, reviewed follow-up, automation and redirect rejection, using a closed mock provider. Run `node tests/cursor-runtime-smoke.mjs` from `cloudflare`.

## Cursor unreachable fix

Workers rejected `redirect: error` before sending the request, which the catch handler mislabeled as an unreachable provider. The adapter now uses `redirect: manual` and rejects non-success responses without following redirects, so credentials cannot be forwarded to a redirected destination. It imports Buffer explicitly from `node:buffer` and constructs request options outside the network catch. The runtime smoke test covers the real Workers implementation in addition to Node unit tests.

## Upstream references

- https://cursor.com/docs/cloud-agent/api/endpoints
- https://cursor.com/docs/cloud-agent/api/v0
- https://cursor.com/docs/cloud-agent/automations
- https://github.com/cursor/terraform-provider-cursor/blob/main/internal/provider/client.go
- https://github.com/cursor/terraform-provider-cursor/blob/main/internal/proto/v1/automations.pb.go

The automation adapter follows Cursor's published provider contract, which may change independently of its REST API. Full chat history uses the documented legacy endpoint; if Cursor cannot return it, Rynlo reports the error rather than inventing a conversation.

## Follow-up — 2026-11-11

- Added Open chat by link and Read chat for saved Cursor agent links. Direct links accept the agent path form or the legacy single `id` query parameter; credentials, fragments and unrelated parameters are refused.
- Duplicate list calls are blocked. Disconnect/key replacement invalidate old list responses. A late follow-up response cannot overwrite a different dialog. Tests cover these races.
- The user-supplied chat identifier was rejected by Cursor with HTTP 400. Rynlo now explains the cloud-chat ID limitation without reflecting the upstream response. A valid cloud chat and automation link are still needed for live history/follow-up and automation verification. No Cursor run was started.
- The user then prioritized Codex. Cursor live verification is paused, not marked complete; Claude remains on standby.
