import type { ElectronReleaseChannel, PostUpdateReleaseNotesPayload, UpdateStatePayload } from "@lcode/shared";
export type UpdateStatusDialogPhase = "before-download" | "downloading" | "downloaded";
export type UpdateActionInFlight = "download" | "cancel" | "skip" | "restart" | null;
export type UpdateStatusViewModel = {
    dialogPhase: UpdateStatusDialogPhase;
    displayVersion: string | null;
    progressLabel: string | null;
    progressValue: number;
    releaseNotesPayload: PostUpdateReleaseNotesPayload | undefined;
    skippableVersion: string | null;
    updateChannel: ElectronReleaseChannel | undefined;
};
export function deriveUpdateStatusViewModel({ legacyReadyVersion, updateState, }: { legacyReadyVersion: string | null; updateState: UpdateStatePayload | null; }): UpdateStatusViewModel {
    const isDownloadingUpdate = updateState?.kind === "download-progress";
    const readyVersion = resolveReadyVersion({ legacyReadyVersion, updateState });
    const progressVersion = isDownloadingUpdate ? updateState.version : null;
    const availableVersion = updateState?.kind === "update-available" ? updateState.version : null;
    const displayVersion = readyVersion ??
        progressVersion ??
        availableVersion ??
        (isDownloadingUpdate ? "\u2026" : null);
    return {
        dialogPhase: readyVersion
            ? "downloaded"
            : isDownloadingUpdate
                ? "downloading"
                : "before-download",
        displayVersion,
        progressLabel: getUpdateDownloadProgressLabel(updateState),
        progressValue: getUpdateDownloadProgressValue(updateState),
        releaseNotesPayload: getUpdateReleaseNotesPayload(updateState),
        skippableVersion: updateState?.kind === "update-available" || updateState?.kind === "download-progress"
            ? (updateState.version ?? null)
            : null,
        updateChannel: updateState?.kind === "update-available" ||
            updateState?.kind === "download-progress" ||
            updateState?.kind === "update-downloaded"
            ? updateState.channel
            : undefined,
    };
}
export function isUpdateActionCompleted(action: UpdateActionInFlight, updateState: UpdateStatePayload | null) {
    return ((action === "download" &&
        (updateState?.kind === "download-progress" || updateState?.kind === "update-downloaded")) ||
        (action === "cancel" && updateState?.kind !== "download-progress") ||
        (action === "skip" &&
            updateState?.kind !== "update-available" &&
            updateState?.kind !== "download-progress"));
}
function getUpdateDownloadProgressLabel(updateState: UpdateStatePayload | null) {
    if (updateState?.kind !== "download-progress") {
        return null;
    }
    const { totalBytes, transferredBytes } = updateState;
    if (typeof transferredBytes === "number" &&
        Number.isFinite(transferredBytes) &&
        transferredBytes >= 0 &&
        typeof totalBytes === "number" &&
        Number.isFinite(totalBytes) &&
        totalBytes > 0) {
        return `${formatMegabytes(transferredBytes)} / ${formatMegabytes(totalBytes)}`;
    }
    return null;
}
function resolveReadyVersion({ legacyReadyVersion, updateState, }: { legacyReadyVersion: string | null; updateState: UpdateStatePayload | null; }) {
    if (updateState?.kind === "update-downloaded") {
        return updateState.version;
    }
    return updateState === null ? legacyReadyVersion : null;
}
function getUpdateDownloadProgressValue(updateState: UpdateStatePayload | null) {
    const rawProgressValue = updateState?.kind === "download-progress" ? Number(updateState.progress) : 0;
    return Number.isFinite(rawProgressValue) ? Math.max(0, Math.min(100, rawProgressValue)) : 0;
}
function getUpdateReleaseNotesPayload(updateState: UpdateStatePayload | null) {
    return updateState?.kind === "update-available" ||
        updateState?.kind === "download-progress" ||
        updateState?.kind === "update-downloaded"
        ? updateState.releaseNotes
        : undefined;
}
function formatMegabytes(bytes: number) {
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}
