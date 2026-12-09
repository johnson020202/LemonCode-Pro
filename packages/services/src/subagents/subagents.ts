import type { LCodeProvider, AgentSummary, AgentsListResult, AgentCreateParams, AgentUpdateParams, AgentDeleteParams, BuiltInSubagentModelOverrideParams, PluginSubagentModelOverrideParams, SubagentsListMode } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface ISubagentsService {
  list(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; mode?: SubagentsListMode; }): Promise<AgentsListResult>;
  setEnabled(params: { agentId: string; enabled: boolean }): Promise<void>;
  setBuiltInModelOverride(params: BuiltInSubagentModelOverrideParams): Promise<void>;
  setPluginAgentModelOverride(params: PluginSubagentModelOverrideParams): Promise<void>;
  getPrimaryUserAgentsDirectory(params: { provider: LCodeProvider }): Promise<{ path: string }>;
  createAgent(params: AgentCreateParams): Promise<{ agent: AgentSummary }>;
  updateAgent(params: AgentUpdateParams): Promise<{ agent: AgentSummary }>;
  deleteAgent(params: AgentDeleteParams): Promise<void>;
}
export const ISubagentsService = createServiceDescriptor<ISubagentsService>(
  ServiceChannels.Subagents,
);
