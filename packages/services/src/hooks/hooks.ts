import type { Hook, LCodeWorkspaceHookTrustGrantResult } from "@lcode/shared";
import type { WorkspaceHookBundleSnapshotData } from "@lcode/shared/workspace-hook-discovery";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IHooksService {
  loadHooks(params: { workspaceIdentity?: string; workspacePath: string }): Promise<{ hooks: Hook[]; hooksEnabled: boolean; workspaceHookSnapshot?: WorkspaceHookBundleSnapshotData; trustStoreCorrupt?: boolean; }>;
  saveHooks(params: { workspaceIdentity?: string; workspacePath: string; hooks: Hook[]; }): Promise<void>;
  grantWorkspaceHookTrust?(params: { workspaceIdentity?: string; workspacePath: string; bundleDigest: string; hookDeclarationDigest: string; }): Promise<LCodeWorkspaceHookTrustGrantResult>;
}
export const IHooksService = createServiceDescriptor<IHooksService>(ServiceChannels.Hooks);
