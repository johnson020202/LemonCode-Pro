import type { CuaPermissionKind } from "@lcode/shared";
import type { CuaPermissionStatus } from "@lcode/services";
function isActionablePermissionState(state: CuaPermissionStatus["accessibility"]): boolean {
    return state === "denied" || state === "stale";
}
export function requiredCuaPermissionsForFreshStatus(status: CuaPermissionStatus | null): CuaPermissionKind[] {
    if (!status)
        return [];
    const required: CuaPermissionKind[] = [];
    if (isActionablePermissionState(status.accessibility)) {
        required.push("accessibility");
    }
    if (isActionablePermissionState(status.screenRecording)) {
        required.push("screen_recording");
    }
    return required;
}
