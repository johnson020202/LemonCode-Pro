import type { RemoteWizardStep } from "@/RemoteConnectionWizardChrome.js";
interface RemoteConnectionDialogSnapshot { currentStep: RemoteWizardStep; loading: boolean; connectedSessionId: string | null; }
type RemoteConnectionCompletionStatus = "success" | "error";
interface RemoteConnectionCompletionDialogState { open: boolean; step: RemoteWizardStep; }
interface RemoteConnectionDirectoryFailureState { connectedSessionId: string | null; step: RemoteWizardStep; }
export function isRemoteConnectionFlowActive(snapshot: RemoteConnectionDialogSnapshot): boolean {
    return snapshot.loading || Boolean(snapshot.connectedSessionId);
}
export function shouldResetRemoteConnectionOnOpen(snapshot: RemoteConnectionDialogSnapshot): boolean {
    return !isRemoteConnectionFlowActive(snapshot);
}
export function getRemoteConnectionCompletionDialogState(status: RemoteConnectionCompletionStatus): RemoteConnectionCompletionDialogState {
    return { open: true, step: status === "success" ? "directory" : "connecting", };
}
export function getRemoteConnectionDirectoryFailureState(params: { connectedSessionId: string; sessionStillRegistered: boolean; }): RemoteConnectionDirectoryFailureState {
    if (params.sessionStillRegistered) {
        return { connectedSessionId: params.connectedSessionId, step: "directory", };
    }
    return { connectedSessionId: null, step: "settings", };
}
