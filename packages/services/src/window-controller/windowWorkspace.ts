import type { Event } from "@lcode/rpc";
import type { WindowWorkspaceCatalogEntry, WindowWorkspaceRpcCall, WindowWorkspaceRpcListen } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IWindowWorkspaceService {
    getCatalog(): Promise<WindowWorkspaceCatalogEntry[]>;
    onDidChangeCatalog: Event<WindowWorkspaceCatalogEntry[]>;
    call(params: WindowWorkspaceRpcCall): Promise<unknown>;
    onDynamicScopedEvent(params: WindowWorkspaceRpcListen): Event<unknown>;
}
export const IWindowWorkspaceService = createServiceDescriptor<IWindowWorkspaceService>("window-workspace");
