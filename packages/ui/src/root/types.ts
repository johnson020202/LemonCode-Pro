import type { IPlatformService, UserInfo } from "@lcode/shared";
import type { IServiceAccessor } from "@lcode/services";
import type { ReactNode } from "react";
import type { CreateTaskRequest } from "@/app-shell/types.js";
export interface RootProps {
  services: IServiceAccessor;
  platform: IPlatformService;
  initialWorkspaceAbsPath?: string;
  initialWorkspacePurpose?: import("@lcode/shared").WorkspacePurpose;
  unavailableWorkspacePath?: string;
  initialWorkspaceIdentity?: string;
  initialTaskId?: string;
  isDesktop?: boolean;
  isMacDesktop?: boolean;
  isWindowsDesktop?: boolean;
  restoreSession?: boolean;
  navigationStorageKey?: string;
  supportsSettings?: boolean;
  allowOpenWorkspace?: boolean;
  preferDirectoryBrowser?: boolean;
  supportsEmbeddedBrowser?: boolean;
  allowRemoteWorkspace?: boolean;
  initialWorkspaceLoadingFallback?: ReactNode;
  assistantCodeCommentCardsEnabled?: boolean;
}
export interface WorkspaceSettingsLayerProps {
  workspaceScopedServices?: IServiceAccessor;
  isDesktop?: boolean;
  isMacDesktop?: boolean;
  isWindowsDesktop?: boolean;
  windowsWindowControlsRightPaddingPx?: number;
  captionWorkspacePath?: string | null;
  onBack?: () => void;
  onCreateTask?: (request?: CreateTaskRequest) => void;
  onOpenWorkspace?: () => void;
  allowOpenWorkspace?: RootProps["allowOpenWorkspace"];
  onLogin?: () => void;
  onLogout?: () => void;
  user?: UserInfo | null;
}
