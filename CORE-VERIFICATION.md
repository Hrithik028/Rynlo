# Core functionality verification — 2026-11-10

Scope: core testing and repairs in the existing Cloudflare worktree. Account/signup work, deployment, release packaging and publishing remain paused. The installed Windows 0.7.2 package is unchanged.

## Repairs in this pass

- `agent.py`: project/Git discovery runs separately from the eight-second heartbeat. A slow repository can no longer hold up PC presence; a Git metadata timeout retains the project with unknown change information. Connection events follow actual hub acknowledgements and report failure/recovery without duplicate notifications.
- `apps/runtime/relay_runtime.py`: emits `RELAY_READY` only after the first successful heartbeat; emits `RELAY_CONNECTION` for subsequent health changes.
- `apps/windows/Program.cs`: distinguishes hub page loading from the PC agent connecting. Both must be ready for Connected status. Navigation failure, WebView failure, runtime exit and explicit disconnect clear that status.
- `tests/test_agent_health.py`: four regressions cover slow discovery, rejected heartbeats, Git timeouts and connection transitions.
- `tests/check_packaged_runtime.py --source`: exercises the source runtime without building a distribution. It checks acknowledged readiness immediately, rejects an occupied local port, and verifies shutdown/port release after parent-pipe EOF.

## Verified

- Python: 103 tests run, 102 passed, one opt-in WebRTC test skipped. Then all 11 video tests passed with `RELAY_TEST_WEBRTC=1`, including that synthetic RTP/stop test; all 103 distinct Python tests are covered. Workers: 45 tests passed. Presentation and live-viewer JavaScript regressions passed.
- Source runtime integration check passed. Windows Release compilation passed with zero warnings and errors; no installer or ZIP was produced.
- Real PC agent connected to the existing hosted HTTPS hub; 26 projects discovered. Used existing device credentials and existing user-enabled capabilities.
- Approved harmless shell command returned the expected marker. Rejected command did not execute. A running sleep command was cancelled without reaching its final marker.
- Real Codex instruction returned `RYNLO_CORE_QA_OK`. Listing and reading the new test session succeeded. Continuing it returned `RYNLO_CONTINUE_QA_OK` in a different session, preserving the original.
- Saved bot link created, read back, then removed. This verifies saved links, not execution or import of third-party bots.
- Browser received actual live desktop video. Independent authenticated requests received fresh screenshot fallback frames. Stopping the viewer disabled its controls; all desktop test sessions were stopped.

## Outstanding / not represented as passed

- Claude live execution requires login. The user explicitly chose to leave it blocked. Session listing succeeded with zero Relay-project sessions; protocol tests passed.
- Remote text requests were accepted by the hub, reached the PC worker and returned success from Windows SendInput, but text was not observed in the blank Notepad target. Foreground-window interference was observed during the same-PC test. This does not establish the cause or prove full input works. Remote mouse/key/text control still needs end-to-end confirmation from a separate client, with a known focused target.
- Physical Android camera pairing, native app behaviour and phone-on-mobile-data access were not tested in this pass. Same-PC video success does not prove WebRTC connectivity across different networks; screenshot fallback uses the hub.
- Cursor account/API execution and provider-owned bots were not live-tested. No new provider integration was added.
- Windows connection-status repairs are source/build verified, not installed-package verified. A future package is required to distribute those changes.

Runtime credentials and local diagnostic scripts remain outside Git. No owner token, device token, account credential, desktop frame or private conversation text is included here.

## Codex local preview follow-up — 2026-11-11

- User requested Codex first; Claude stays on standby and Cursor live checks are paused. Packaging and deployment remain paused.
- Private Workers preview on localhost:8797 has an outbound coding agent scoped to `D:\Project\Relay`. This preview agent has no shell or desktop capability enabled.
- Initial app-server startup failed because the tool sandbox could not write Codex's existing SQLite state. After explicit filesystem permission and agent restart, live Codex start, list, read and fork/continue all passed. Both test instructions requested a fixed reply and prohibited tools/file changes; no tool approvals were granted. The continued session had a different ID from the original.
- `web/coding.js`: session refresh remains on the sessions page; loading, empty and failed results are distinguished; duplicate reads are blocked; failure releases the request lock for retry; internal `notLoaded` status displays as Saved. Connection setup describes independent provider sign-ins.
- 17 Python coding tests pass. New `tests/test_coding_ui.cjs` covers session states, escaped errors, duplicate requests and retry. Presentation tests also pass. Workers suite now has 54 passing tests; the Cursor runtime smoke and UI tests pass.
- These are source/local-preview results. Installed Windows/Android packages and the public hub have not been updated by this pass. Physical phone access and remote desktop input remain outside this verification.

## Local Codex project tree — 2026-11-11

- Added a collapsible project-folder tree with chats underneath, full paths to distinguish matching folder names, current/archived filters, and Load more chats. Additional pages merge into the existing groups without duplicate chat IDs. Group expansion survives normal refreshes.
- `agent.py` has a separate `--allow-all-codex-chats` opt-in (also requires coding enabled). Enabled on the private local preview agent only. `coding.py` lists across the local Codex profile with 25-item pages and reads cross-project history only when opted in. Both Python and Workers hubs validate this capability at submission and claim; all-local scope cannot start a model run. Running/forking still validates the exact selected project inside the agent roots.
- Broad browsing exposed a long-conversation failure: a 20-turn response exceeded the RPC limit. History now uses `thread/items/list` in 20-item pages, returns only user/assistant text with explicit omission/truncation notes, and offers Load older history. Read details show the conversation's actual folder rather than the connection's anchor project.
- Live local verification: first page returned 25 chats across 19 folders; second page returned another 25. Archived listing succeeded with zero results. A long conversation outside the execution roots and its older history page both loaded successfully after the fix. No model runs were needed for these browsing checks.
- Validation: 55 Workers tests pass; Codex UI and shared presentation tests pass, including duplicate folder names, escaping, pagination and scope separation. Full Python suite ran 107 tests: 105 passed, one optional WebRTC test skipped, one HTTP security test had a Windows connection reset and passed on its isolated rerun. This gives 106 distinct passing Python tests with one optional skip.
- Uses the installed Codex app-server interface documented at https://learn.chatgpt.com/docs/app-server. Lists chats indexed in this local user's Codex state; it does not retrieve chats belonging only to another computer or cloud account. History shows text, not complete tool/attachment rendering.
- Still local preview only. No release package, hosted deployment or Git push was performed.

## Codex project assignments and unassigned chats — 2026-11-11

- `coding_projects.py` reads optional local Codex project labels and assignments without changing them. Current app-server project IDs take priority; explicit projectless chats, missing assignments and ambiguous shared folders remain unassigned. Without an assignment, a unique known project root or recognizable project folder can provide a label. This is compatibility metadata, not an execution permission.
- `web/coding.js` groups by project identity and places all unassigned chats in one subsection. Continue chat opens a message form; when the source folder is outside the available projects, the user chooses a destination on the same computer. History and completed results also offer Continue chat. The original conversation remains intact because continuations fork it.
- Both hubs validate the explicit local-chat continuation flag, require the PC's all-local-chat capability and a discovered destination, retain request review, and recheck the capability at claim. `coding.py` still validates the destination against the agent roots. Project-list pages shrink automatically when long labels would exceed the hub result limit, retaining correct pagination.
- Validation: 27 Python coding tests, 56 Workers tests, coding UI, shared presentation and Cursor UI tests passed. The local preview listed 25 chats: 17 with project labels and 8 unassigned. A dedicated harmless unassigned test chat was continued through the local hub; the response marker, distinct new chat ID, selected destination and unchanged original folder were verified. Tool approvals were not granted.
- Browser verification: actual project labels and a single Unassigned chats subsection appeared; Continue chat opened the destination picker and message field. At a 390px viewport the document had no horizontal overflow. No physical Android test, app packaging, hosted deployment or Git push occurred.

## Same-chat Codex replies — 2026-11-11

- New browser replies explicitly request `continuation: resume`. The worker calls `thread/resume` with `excludeTurns: true`, verifies the returned ID, then appends a turn to that same chat. It does not fall back to a fork on failure. Older queued requests retain their original branching semantics. Claude is unchanged.
- Both hubs validate the mode and require the new `codex_resume` agent capability at submission and claim. An outdated agent is blocked instead of silently creating a branch. Existing root checks, local-chat opt-in, request review and tool approval handling remain in place. Unassigned chats can choose an allowed working folder while retaining their chat ID.
- The worker rejects chats reported as active before or after resume. This is based on Codex's reported runtime status; independent clients can race, so the UI asks the user to finish a reply in another client before sending here. Cross-client simultaneous writing was not tested.
- Validation: 30 Python coding tests, 57 Workers tests, coding UI and shared presentation tests passed. A dedicated live conversation received an initial reply plus two subsequent replies, all with exactly the same chat ID. A fresh history read contained all three assistant responses. No tool approvals were granted. These checks used only a dedicated test chat.
- Local preview only; no app packages, production deployment or Git push. Protocol reference: https://learn.chatgpt.com/docs/app-server.

## Preserve the original Codex project — 2026-11-11

- Same-chat replies no longer offer a replacement project folder. The form passes the saved chat's original folder, both hubs retain it in the reviewed request, and the worker verifies that it matches the current Codex metadata and lies inside the agent's allowed roots. A stale folder or a folder outside those roots fails before resume; it cannot silently relocate the chat. The legacy fork path remains separate.
- Regression checks: 30 Python coding tests, 57 Workers tests, coding UI and shared presentation tests passed. Added checks for folder mismatch rejection, original nested folder continuation, invalid folder input, and the absence of a folder picker in the reply form.
- Live verification reused only the dedicated unassigned test conversation. The reply kept its original ID and nested working folder. A separate Codex app-server read confirmed the original and new assistant replies in that chat's saved history. The native Codex window's automatic refresh behaviour was not tested.
- Browser preview shows the fixed original folder and the same-conversation explanation. Installed packages and the public hub remain unchanged.

## Conversation window — 2026-11-11

- `web/coding-chat.js` replaces the Codex continuation questionnaire with a transcript and persistent composer. Both Read history and Continue chat open it. Project details are collapsed; model and timeout fields are absent. Messages send to the same saved chat and original folder. Send creates and approves only that newly submitted owner message; tool permission requests still require a separate inline decision. Pending messages can be retried or discarded without creating another task; running responses can be stopped.
- `coding.py` now returns structured user/assistant history with stable item IDs, bounded serialized size and explicit long-text truncation. The chat view loads older pages, merges by ID, displays live task output and replaces completed output with saved history. Draft text survives state refresh, incoming output and connection errors. Closing a dialog prevents late history results from replacing another dialog.
- Shared modal/refresh hooks update only the transcript and status, preserving the composer. Both asset servers and the HTML entrypoint serve the new module. Styles keep the composer fixed within the window while the transcript scrolls.
- Validation: 31 Python coding tests, 57 Workers tests, chat-window UI, existing coding UI, shared presentation and Cursor UI regressions passed. Through the actual browser UI, sent a harmless message in the dedicated test chat and observed its reply in place. API verification confirmed the same ID, unchanged folder and the response in structured saved history. The next draft survived the reply. At 390px viewport, no horizontal document overflow occurred and the input and Send button remained inside the viewport. No physical Android test was performed.
- Source/local preview only. No installers, hosted deployment or Git push.

## D drive migration — 2026-11-13

- Copied and SHA-256 verified all 3,718 non-Git files from the former C: worktree into D:\Project\Relay, including ignored local runtime/build data. Original destination files were preserved under work/move-to-d-2026-11-12. The manifest is private and ignored.
- D: is the authoritative development folder. AGENTS.md records this requirement; private preview/agent launch paths now point to D:. The existing Git repository was retained and fast-forwarded to the source branch before overlaying its uncommitted changes.
- From D: 31 Python coding tests, 57 Workers tests, chat UI, coding UI, shared presentation and Cursor UI checks passed. Git diff whitespace check passed. Private work data and .dev.vars remain ignored.
- The local hub at http://127.0.0.1:8797 and its coding agent were restarted from D:. Live read-only checks passed for two 25-chat pages, archived listing, and cross-project history.
- Cleanup is incomplete: Codex archive_worktree refused to archive the former C: checkout because another active task still uses it. It is preserved for that task; this preview does not run from it. No manual deletion was attempted.
- No installer build, deployment or Git push was performed.
