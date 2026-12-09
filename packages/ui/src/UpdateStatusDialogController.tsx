import type { IPlatformService, UpdateStatePayload } from "@lcode/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { UpdateStatusDialog } from "@/UpdateStatusDialog.js";
import { formatUpdateReleaseDate, getLocalizedUpdateReleaseNotes } from "@/updateReleaseNotes.js";
import { deriveUpdateStatusViewModel, isUpdateActionCompleted, type UpdateActionInFlight, type UpdateStatusViewModel } from "@/updateStatusModel.js";
export function UpdateStatusDialogController({ platform, version, updateState, open, onOpenChange, edgeToEdge = false, showOverlay = true, }: {
    platform: IPlatformService;
    version: string | null;
    updateState: UpdateStatePayload | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    edgeToEdge?: boolean;
    showOverlay?: boolean;
}) {
    const { intl, locale } = useLCodeIntl();
    const requestConfirmation = useConfirmDialog();
    const [autoDownloadAndInstallUpdates, setAutoDownloadAndInstallUpdates] = useState(false);
    const [updateActionInFlight, setUpdateActionInFlightState] = useState<UpdateActionInFlight>(null);
    const updateActionInFlightRef = useRef<typeof updateActionInFlight>(null);
    const releaseNotesCacheRef = useRef(new Map<string, { releaseDateLabel: string | null; releaseNotes: { title: string; markdown: string; }; }>());
    const setUpdateActionInFlight = useCallback((nextAction: typeof updateActionInFlight) => {
        updateActionInFlightRef.current = nextAction;
        setUpdateActionInFlightState(nextAction);
    }, []);
    const updateStatusViewModel = deriveUpdateStatusViewModel({ legacyReadyVersion: version, updateState, });
    const lastVisibleUpdateStatusViewModelSelection = useRef<UpdateStatusViewModel | null>(null);
    const renderedUpdateStatusViewModel = updateStatusViewModel.displayVersion || updateActionInFlight === null
        ? updateStatusViewModel
        : (lastVisibleUpdateStatusViewModelSelection.current ?? updateStatusViewModel);
    const { dialogPhase, displayVersion, progressLabel, progressValue, releaseNotesPayload: updateReleaseNotesPayload, skippableVersion, } = renderedUpdateStatusViewModel;
    const localizedUpdateReleaseNotes = getLocalizedUpdateReleaseNotes(updateReleaseNotesPayload, locale);
    const formattedReleaseDate = formatUpdateReleaseDate(updateReleaseNotesPayload?.releaseDate, locale);
    const releaseNotesCacheKey = displayVersion ? `${locale}:${displayVersion}` : null;
    useEffect(() => {
        if (!updateStatusViewModel.displayVersion) {
            return;
        }
        lastVisibleUpdateStatusViewModelSelection.current = updateStatusViewModel;
    }, [updateStatusViewModel]);
    useEffect(() => {
        let disposed = false;
        const refreshAutoUpdatePreferences = () => {
            void platform
                .getAutoUpdatePreferences?.()
                .then((preferences) => {
                if (!disposed) {
                    setAutoDownloadAndInstallUpdates(preferences.autoDownloadAndInstallUpdates);
                }
            })
                .catch(() => {
                if (!disposed) {
                    setAutoDownloadAndInstallUpdates(false);
                }
            });
        };
        refreshAutoUpdatePreferences();
        const disposeSettingsChanged = platform.onSettingsChanged?.(refreshAutoUpdatePreferences) ?? (() => { });
        return () => {
            disposed = true;
            disposeSettingsChanged();
        };
    }, [platform]);
    useEffect(() => {
        if (!releaseNotesCacheKey || !localizedUpdateReleaseNotes) {
            return;
        }
        releaseNotesCacheRef.current.set(releaseNotesCacheKey, { releaseDateLabel: formattedReleaseDate, releaseNotes: localizedUpdateReleaseNotes, });
        if (releaseNotesCacheRef.current.size > 8) {
            const oldestCacheKey = releaseNotesCacheRef.current.keys().next().value;
            if (oldestCacheKey) {
                releaseNotesCacheRef.current.delete(oldestCacheKey);
            }
        }
    }, [formattedReleaseDate, localizedUpdateReleaseNotes, releaseNotesCacheKey]);
    const cachedReleaseNotes = releaseNotesCacheKey
        ? releaseNotesCacheRef.current.get(releaseNotesCacheKey)
        : undefined;
    const restoredUpdateReleaseNotes = localizedUpdateReleaseNotes ?? cachedReleaseNotes?.releaseNotes ?? null;
    const restoredReleaseDate = formattedReleaseDate ?? cachedReleaseNotes?.releaseDateLabel ?? null;
    const visibleUpdateReleaseNotes = dialogPhase === "downloading" ? null : restoredUpdateReleaseNotes;
    const handleOpenReleaseNotesExternalUrl = useCallback((url: string) => platform.openExternal(url), [platform]);
    const handleDownloadUpdate = useCallback(async () => {
        if (updateActionInFlightRef.current) {
            return;
        }
        setUpdateActionInFlight("download");
        try {
            await platform.downloadUpdate();
        }
        catch (error) {
            setUpdateActionInFlight(null);
            throw error;
        }
    }, [platform, setUpdateActionInFlight]);
    const handleAutoDownloadAndInstallUpdatesChange = useCallback(async (enabled: boolean) => {
        setAutoDownloadAndInstallUpdates(enabled);
        await platform.setAutoDownloadAndInstallUpdates?.(enabled);
        if (enabled && updateState?.kind === "update-available") {
            await handleDownloadUpdate();
        }
    }, [handleDownloadUpdate, platform, updateState?.kind]);
    const handleCancelDownload = useCallback(async () => {
        if (updateActionInFlightRef.current) {
            return;
        }
        setUpdateActionInFlight("cancel");
        try {
            await platform.cancelUpdateDownload();
        }
        catch (error) {
            setUpdateActionInFlight(null);
            throw error;
        }
    }, [platform, setUpdateActionInFlight]);
    const handleSkipUpdate = useCallback(async () => {
        if (!skippableVersion || updateActionInFlightRef.current) {
            return;
        }
        setUpdateActionInFlight("skip");
        try {
            await platform.skipUpdateVersion(skippableVersion);
            onOpenChange(false);
        }
        catch (error) {
            setUpdateActionInFlight(null);
            throw error;
        }
    }, [onOpenChange, platform, setUpdateActionInFlight, skippableVersion]);
    const handleRestartUpdate = useCallback(async () => {
        if (updateActionInFlightRef.current) {
            return;
        }
        const activity = await platform.getDesktopSessionActivity?.();
        const runningTaskCount = activity?.runningAgentSessionCount ?? 0;
        if (runningTaskCount > 0) {
            const confirmed = await requestConfirmation({
                title: intl.formatMessage({ id: "updateReady.confirm.title" }, { version: displayVersion ?? "", }),
                description: intl.formatMessage({ id: "updateReady.confirm.description", }),
                confirmLabel: intl.formatMessage({ id: "updateReady.confirm.ok" }),
                cancelLabel: intl.formatMessage({ id: "updateReady.confirm.cancel" }),
            });
            if (!confirmed) {
                return;
            }
        }
        setUpdateActionInFlight("restart");
        try {
            await platform.quitAndInstallUpdate();
        }
        catch (error) {
            setUpdateActionInFlight(null);
            throw error;
        }
    }, [displayVersion, intl, platform, requestConfirmation, setUpdateActionInFlight]);
    useEffect(() => {
        if (!displayVersion && updateState !== null) {
            onOpenChange(false);
        }
    }, [displayVersion, onOpenChange, updateState]);
    useEffect(() => {
        if (!updateActionInFlight) {
            return;
        }
        if (isUpdateActionCompleted(updateActionInFlight, updateState)) {
            setUpdateActionInFlight(null);
            return;
        }
        if (updateActionInFlight === "restart") {
            if (updateState !== null && updateState.kind !== "update-downloaded") {
                setUpdateActionInFlight(null);
            }
            return;
        }
        const timeout = globalThis.setTimeout(() => {
            setUpdateActionInFlight(null);
        }, 1500);
        return () => {
            globalThis.clearTimeout(timeout);
        };
    }, [setUpdateActionInFlight, updateActionInFlight, updateState?.kind]);
    if (!displayVersion)
        return null;
    const releaseDateLabel = restoredReleaseDate
        ? intl.formatMessage({ id: "updateDialog.releaseDate" }, { date: restoredReleaseDate })
        : null;
    return (<UpdateStatusDialog autoDownloadAndInstallUpdates={autoDownloadAndInstallUpdates} displayVersion={displayVersion} edgeToEdge={edgeToEdge} intl={intl} isUpdateActionPending={updateActionInFlight !== null} localizedUpdateReleaseNotes={visibleUpdateReleaseNotes} onAutoDownloadAndInstallUpdatesChange={handleAutoDownloadAndInstallUpdatesChange} onCancelDownload={handleCancelDownload} onDownloadUpdate={handleDownloadUpdate} onOpenChange={onOpenChange} onOpenReleaseNotesExternalUrl={handleOpenReleaseNotesExternalUrl} onRestartUpdate={handleRestartUpdate} onSkipUpdate={handleSkipUpdate} open={open} phase={dialogPhase} progressLabel={progressLabel} progressValue={progressValue} releaseDateLabel={releaseDateLabel} showOverlay={showOverlay} skippableVersion={skippableVersion}/>);
}
