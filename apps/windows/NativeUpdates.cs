using System.Text.Json;
using Velopack;
using Velopack.Sources;

namespace RelayDesktop;

internal sealed partial class RelayForm {
    const string NativeReleaseRepository = "https://github.com/Hrithik028/rynlo-updates";
    readonly SoftButton nativeUpdateButton = new() { Text = "Check app updates", Height = 36 };
    readonly System.Windows.Forms.Timer nativeUpdateTimer = new() { Interval = 6 * 60 * 60 * 1000 };
    readonly CancellationTokenSource nativeUpdateCancel = new();
    UpdateManager? nativeUpdates;
    bool checkingNativeUpdate;

    void StartNativeUpdates() {
        nativeUpdates = new UpdateManager(new GithubSource(NativeReleaseRepository, null, false));
        nativeUpdateButton.Click += async (_, _) => {
            if (nativeUpdates.UpdatePendingRestart != null) RestartForNativeUpdate();
            else await CheckNativeUpdate(true);
        };
        Shown += async (_, _) => await CheckNativeUpdate(false);
        nativeUpdateTimer.Tick += async (_, _) => await CheckNativeUpdate(false);
        nativeUpdateTimer.Start();
        FormClosed += (_, _) => {
            nativeUpdateTimer.Dispose();
            nativeUpdateCancel.Cancel();
            nativeUpdateCancel.Dispose();
        };
    }

    async Task CheckNativeUpdate(bool manual) {
        var manager = nativeUpdates;
        if (checkingNativeUpdate || closing || manager == null) return;
        if (!manager.IsInstalled) {
            nativeUpdateButton.Text = "App updater setup";
            if (manual) MessageBox.Show(this,
                "Run Rynlo Setup once to enable automatic downloads. Open Rynlo from the new Start menu shortcut.",
                "One-time setup", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        checkingNativeUpdate = true;
        nativeUpdateButton.Enabled = false;
        var cancellation = nativeUpdateCancel.Token;
        try {
            if (manager.UpdatePendingRestart == null) {
                nativeUpdateButton.Text = "Checking app updates…";
                var update = await manager.CheckForUpdatesAsync();
                cancellation.ThrowIfCancellationRequested();
                if (update != null) {
                    nativeUpdateButton.Text = "Downloading app update…";
                    await manager.DownloadUpdatesAsync(update, cancelToken: cancellation);
                }
            }
            if (closing) return;
            bool ready = manager.UpdatePendingRestart != null;
            nativeUpdateButton.Text = ready ? "Restart to update" : "Check app updates";
            if (manual && !ready) MessageBox.Show(this, "Your installed Rynlo app is up to date.",
                "App updates", MessageBoxButtons.OK, MessageBoxIcon.Information);
        } catch (OperationCanceledException) when (cancellation.IsCancellationRequested) {
        } catch (Exception) {
            if (closing) return;
            nativeUpdateButton.Text = "Retry app update check";
            if (manual) MessageBox.Show(this,
                "The app update could not be checked or verified. Check your internet connection and try again.",
                "App updates", MessageBoxButtons.OK, MessageBoxIcon.Information);
        } finally {
            checkingNativeUpdate = false;
            if (!closing) nativeUpdateButton.Enabled = true;
        }
    }

    void RestartForNativeUpdate() {
        var manager = nativeUpdates;
        var package = manager?.UpdatePendingRestart;
        if (manager == null || package == null || checkingNativeUpdate || closing) return;
        if (runtime != null || starting || stopping) {
            MessageBox.Show(this,
                "Finish your work and disconnect this PC before restarting. The update is already downloaded.",
                "Finish your work first", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        if (MessageBox.Show(this, "Restart Rynlo to install the downloaded app update?",
            "Restart to update", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

        nativeUpdateButton.Enabled = false;
        try {
            var settings = new Settings(hub.Text, root.Text, coding.Checked, desktop.Checked, shell.Checked, local.Checked);
            File.WriteAllText(Path.Combine(data, "settings.json"), JsonSerializer.Serialize(settings));
            manager.ApplyUpdatesAndRestart(package);
        } catch (Exception) {
            nativeUpdateButton.Enabled = true;
            MessageBox.Show(this, "The update could not be started. Select Restart to update to retry.", "App updates");
        }
    }
}
