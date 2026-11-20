# Rynlo web updates

Rynlo has two different version types. The web build is the interface and cloud hub. The installed native version is the Windows/Android shell and the Windows coding/desktop agent. This guide covers the web build. See [Automatic app updates](NATIVE-APPS.md#automatic-app-updates) for the installed Windows and Android apps.

## What happens on a push

1. Commit and push to the main branch of Hrithik028/Relay.
2. GitHub Actions runs the hub tests, browser regression checks and Python syntax checks.
3. Only after those checks pass, the production job installs the pinned dependencies.
4. It downloads the existing phone installer from the current public hub and verifies its size and SHA-256. It also aligns the download QR/link and displayed version with that installer, then checks the generated assets again. This preserves the published native version; untested APKs in the development folder are not released.
5. The build script writes the Git commit ID into the HTML and release.json, and gives every script and stylesheet that version in its URL.
6. Wrangler deploys the web assets and Worker together, retaining the existing Durable Object binding and stored hub data.
7. A final check confirms that the public release.json serves that commit ID.
8. Open apps check every 60 seconds while visible, when brought back to the foreground, and when connectivity returns. A different build shows Update available â€” Reload. The app does not reload automatically.

Pull requests run checks without deploying. Manual workflow runs deploy only when run against main. Deployments are serialized; one deployment is not cancelled halfway through by the next push. A failed pre-deployment check leaves the existing live version in place. If the final verification fails, deployment might already have happened; inspect Cloudflare before retrying.

## One-time setup

In GitHub repository Settings > Secrets and variables > Actions, add:
- CLOUDFLARE_API_TOKEN: a Cloudflare token restricted to the target account, with Workers Scripts Edit and Account Settings Read.
- CLOUDFLARE_ACCOUNT_ID: that Cloudflare account's identifier.

These values belong in GitHub's encrypted secret store, never in source files, screenshots, chat, or command output. The owner token and provider keys are not needed by the workflow; existing Worker secrets stay on Cloudflare.

The workflow file and its referenced scripts/tests must be committed and pushed before the automation can run. GitHub Actions must be enabled for the private repository. Its runner usage is subject to the account's GitHub Actions allowance. This workflow does not change billing settings.

## Test here without installing apps

Use the running local preview at http://127.0.0.1:8797/#codex. This address is for this laptop; localhost on a phone refers to the phone itself.

In PowerShell:

    Set-Location D:\Project\Relay
    .\Set-PreviewVersion.ps1 -Version preview-one

Open or reload the local preview once. Its footer now says Web build preview-one. Keep that tab open.

Then run:

    .\Set-PreviewVersion.ps1 -Version preview-two

Do not refresh the browser manually yet. Click Check for updates in the page footer, or wait up to one minute while the tab is visible. The Update available â€” Reload button should appear.

Click the button. The page reloads, the notice disappears, the footer says Web build preview-two, and your existing sign-in remains valid.

To test draft protection:
1. Open a saved Codex chat and type a harmless draft without sending.
2. Stamp another version, such as preview-three.
3. Wait for the notice inside the chat window.
4. Click Update available â€” Reload. The draft stays in the message box and the app asks you to send it or copy and clear it.
5. Clear the test draft, then click the update button again. It now reloads.

Active PC access sessions, in-flight sends, running/queued coding or shell requests, and edited forms also block reload. Finish or stop the activity first. Drafts are not saved into browser storage by the updater.

To reset the development label afterwards:

    .\Set-PreviewVersion.ps1 -Version development

The stamp command only changes local web files. It does not push, deploy, build an installer, or contact a provider. The preview server must already be running. After editing backend Python code, restart the local agent/hub as appropriate; web reload does not restart those processes.

## Test a real GitHub update

1. Keep the hosted Rynlo website or a hosted-mode app open.
2. Make a small visible web change, run the relevant checks, commit it, and push main.
3. Open https://github.com/Hrithik028/Relay/actions and select Test and update Rynlo hub.
4. Both verify and deploy should succeed. The last step should report that the live hub serves the pushed commit.
5. Return to Rynlo. Within one minute, or after Check for updates, the update notice appears.
6. Click Reload when ready and check the visible change plus the Web build value in the footer.

The very first deployment introduces this checker. An old page that never loaded updates.js cannot show the button yet: refresh or reopen it once after that first deployment. Later web deployments use the button normally.

## What still needs a native update

- Windows launcher controls and its bundled Python coding/desktop agent.
- Android scanner, permissions, connection chrome and other Java code.
- The Windows app's bundled local-mode hub and web assets.

Hosted Android and hosted-mode Windows load the cloud web interface. A web deployment does not upgrade a PC agent. A new web feature may still ask you to update the agent if its required capability is missing. Native updates are not installed silently by this feature.

The current pipeline preserves the existing public APK, not a locally prepared newer APK. To publish a new native release, build and verify it separately, publish its installer/metadata deliberately, then subsequent web deployments preserve that version.

## Troubleshooting and rollback

- No workflow: ensure deploy-hub.yml is on GitHub's main branch and Actions is enabled.
- Missing credential: add the exact two secret names above; rerun the failed workflow.
- Failed tests: fix the failing check; deployment does not run.
- Installer preparation failed: check the existing public hub's download and metadata. Deployment stops rather than publishing a broken phone download.
- No update button: confirm both devices use the same hosted hub, reopen once after the first rollout, and use Check for updates. A local preview and the hosted hub are separate.
- Update blocked: send/copy and clear drafts, finish or close edited forms, and end active sessions.
- Native behavior unchanged: a web update cannot replace installed Windows/Android code.
- Rollback: revert the faulty web commit on main and push the revert. It gets a new build ID and the same checks. Cloudflare's previous-deployment rollback can also restore an older build; clients detect differing IDs in either direction. Database schema changes need separate compatibility review.

## Code map

- .github/workflows/deploy-hub.yml: test-before-deploy pipeline.
- web/updates.js: release checks, notices and reload guards.
- web/index.html and web/style.css: update controls on the page and inside dialogs.
- web/release.json: currently served web build.
- cloudflare/scripts/stamp-release.mjs: consistent build ID and asset URLs.
- cloudflare/scripts/prepare-hosted-download.mjs: preserves the current native download.
- cloudflare/scripts/verify-deployment.mjs: confirms the live commit after deploy.
- hub.py and cloudflare/src/index.js: allowlist the new public static assets; no-store headers still apply.
- Set-PreviewVersion.ps1: local A/B update test without packaging.
