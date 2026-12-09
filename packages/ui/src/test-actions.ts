import type { TaskChatMessage as ChatMessage } from "@/lib/taskChatMessageTypes.js";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import type { ILCodeAgentService } from "@lcode/services";
import type { TaskListE2EActions } from "@/lib/taskListE2EActions.js";
import type { Theme } from "@/useTheme.js";
import { useEffect } from "react";
declare global {
  interface ImportMeta { env: { PROD: boolean; DEV: boolean; [key: string]: unknown }; }
}
export interface TestActions extends TaskListE2EActions {
  getTheme: () => string;
  setTheme: (theme: Theme) => void;
  getLocale: () => "zh-CN" | "en-US";
  setLocale: (locale: "zh-CN" | "en-US") => void;
  setChatMessages: (messages: ChatMessage[]) => void;
  getChatMessageCount: () => number;
  getPluginsOverview: ILCodeAgentService["getPluginsOverview"];
  addPluginMarketplace: ILCodeAgentService["addPluginMarketplace"];
  updatePluginMarketplace: ILCodeAgentService["updatePluginMarketplace"];
  installPlugin: ILCodeAgentService["installPlugin"];
  listPlugins: ILCodeAgentService["listPlugins"];
  getPluginReferenceCatalog: ILCodeAgentService["getPluginReferenceCatalog"];
}
declare global {
  interface Window { __testActions?: TestActions; }
}
export function useTestActions(actions: TestActions) {
  useEffect(() => {
    if (import.meta.env.PROD && !shouldExposeE2EStoreBridge()) return;
    window.__testActions = actions;
    return () => {
      actions.releaseTaskMembershipRefreshHold();
      delete window.__testActions;
    };
  }, [actions]);
}
