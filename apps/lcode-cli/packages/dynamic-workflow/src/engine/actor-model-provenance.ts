export type ActorModelProvenance = "approvedActorOverride" | "scriptActorModel" | "runModel" | "resumePin" | "sessionInherited";
export type WorkflowRunModelProvenance = Extract<ActorModelProvenance, "runModel" | "sessionInherited">;
export interface WorkflowModelSelection {
    providerId: string;
    modelId: string;
    options?: { reasoningLevel?: string; speed?: string; };
}
export interface WorkflowActorModelOverride { siteId?: string; name?: string; ordinal?: number; selection: WorkflowModelSelection; }
export interface PersonaSpec { name?: string; system?: string; model?: WorkflowModelSelection; }
export interface ActorModelBinding { resolvedModel?: string; modelProvenance?: ActorModelProvenance; }
export function actorModelBindingOf(source: ActorModelBinding | undefined): ActorModelBinding {
    return { resolvedModel: source?.resolvedModel, modelProvenance: source?.modelProvenance, };
}
