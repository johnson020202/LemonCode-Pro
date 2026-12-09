import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type { CuaPermissionState, CuaPermissionStatus, CuaPermissionStatusUnavailable, CuaPermissionStatusResult, CuaPermissionStatusQueryOptions, CuaPermissionRestartResult, CuaPermissionRestartOptions, ICuaPermissionService as BrokerICuaPermissionService } from "@lcode/lcode-cua/broker";
export type { CuaPermissionState, CuaPermissionStatus, CuaPermissionStatusUnavailable, CuaPermissionStatusResult, CuaPermissionStatusQueryOptions, CuaPermissionRestartResult, CuaPermissionRestartOptions };
export { isCuaPermissionStatusAvailable, shouldRunCuaScreenCaptureProbe } from "@lcode/lcode-cua/broker/ports";
export interface ICuaPermissionService extends BrokerICuaPermissionService { }
export const ICuaPermissionService = createServiceDescriptor<BrokerICuaPermissionService>(ServiceChannels.CuaPermission);
