# Rynlo working location

- The authoritative project folder is `D:\Project\Relay`.
- Make all Rynlo source changes, run tests, and start development services from this folder.
- Do not create or continue a C: checkout/worktree for this project unless the user explicitly requests one.
- The former `C:\Users\Hrithik\.codex\worktrees\relay-cloudflare\Relay` worktree is retired after migration. It is not the active source.
- Explain substantive code changes and test results in plain language.
- Keep local credentials, preview databases, build output and migration backups out of Git. `work/`, `.state/`, `.dev.vars`, `.env` and build directories are private/runtime data.
- The user wants to test core functionality in the local browser first. Do not package, publish or deploy unless requested.
