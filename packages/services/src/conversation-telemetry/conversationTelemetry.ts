import type { Event } from "@lcode/rpc";
import type { ConversationTelemetryFact } from "@lcode/shared/lcode-protocol-v4";
import type { ILCodeAgentService } from "#src/lcode-agent/lcodeAgent.js";
export interface ConversationTelemetryWorkspaceTarget { workspacePath: string; workspaceIdentity?: string; }
export interface IConversationTelemetryService { onFact(target: ConversationTelemetryWorkspaceTarget): Event<ConversationTelemetryFact>; }
export function createConversationTelemetryService(lcodeAgentService: Pick<ILCodeAgentService, "onDynamicConversationTelemetryFact">): IConversationTelemetryService {
    return { onFact: (target) => lcodeAgentService.onDynamicConversationTelemetryFact(target), };
}
