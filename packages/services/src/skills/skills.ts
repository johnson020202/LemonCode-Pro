import type { LCodeProvider, SkillsPromptContext, SkillsListResult } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface ISkillsService {
  list(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; }): Promise<SkillsListResult>;
  setEnabled(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    provider?: LCodeProvider;
    scope?: "workspace" | "user" | "plugin";
    skillId: string;
    enabled: boolean;
  }): Promise<void>;
  buildPromptContext(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; prompt: string; }): Promise<SkillsPromptContext>;
  copyToCommon(params: { workspacePath: string; workspaceIdentity?: string; skillId: string; }): Promise<{ newPath: string }>;
  removeFromCommon(params: { workspacePath: string; workspaceIdentity?: string; skillId: string; }): Promise<void>;
  deleteSkill(params: { workspacePath: string; workspaceIdentity?: string; skillId: string; }): Promise<void>;
}
export const ISkillsService = createServiceDescriptor<ISkillsService>(ServiceChannels.Skills);
