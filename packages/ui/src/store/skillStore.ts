import { create } from "zustand";
import { normalizeAgentProviderToLCodeAgent, LCODE_AGENT_PROVIDER, type LCodeProvider, type SkillSummary, type SkillsCapability } from "@lcode/shared";
import type { ISkillsService } from "@lcode/services";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import { logger } from "@/logger.js";
interface SkillStoreState {
    workspacePath: string | null;
    workspaceIdentity: string | null;
    loadedWorkspacePath: string | null;
    loadedWorkspaceIdentity: string | null;
    provider: LCodeProvider;
    loadedProvider: LCodeProvider | null;
    skills: SkillSummary[];
    capability: SkillsCapability | null;
    loading: boolean;
    error: string | null;
    initialize: (workspacePath: string, providerOrSkillsService: LCodeProvider | ISkillsService, maybeSkillsService?: ISkillsService, workspaceIdentity?: string) => Promise<void>;
    refresh: (skillsService: ISkillsService, workspaceIdentity?: string) => Promise<void>;
    setEnabled: (skillId: string, providerOrEnabled: LCodeProvider | boolean, scopeOrSkillsService: SkillSummary["scope"] | ISkillsService, enabledOrSkillsService?: boolean | ISkillsService, maybeSkillsService?: ISkillsService, workspaceIdentity?: string) => Promise<void>;
}
const inFlightSkillLoads = new Map<string, ReturnType<ISkillsService["list"]>>();
function getSkillLoadKey(workspacePath: string, provider: LCodeProvider, workspaceIdentity?: string): string {
    return `${workspaceIdentity?.trim() || workspacePath}::${provider}`;
}
function loadSkillsOnce(workspacePath: string, provider: LCodeProvider, skillsService: ISkillsService, workspaceIdentity?: string, options: { bypassCache?: boolean; } = {}): ReturnType<ISkillsService["list"]> {
    const key = getSkillLoadKey(workspacePath, provider, workspaceIdentity);
    if (!options.bypassCache) {
        const current = inFlightSkillLoads.get(key);
        if (current) {
            return current;
        }
    }
    const request = skillsService.list({ workspacePath, workspaceIdentity, provider }).finally(() => {
        if (inFlightSkillLoads.get(key) === request) {
            inFlightSkillLoads.delete(key);
        }
    });
    inFlightSkillLoads.set(key, request);
    return request;
}
export const useSkillStore = create<SkillStoreState>((set, get) => ({
    workspacePath: null,
    workspaceIdentity: null,
    loadedWorkspacePath: null,
    loadedWorkspaceIdentity: null,
    provider: LCODE_AGENT_PROVIDER,
    loadedProvider: null,
    skills: [],
    capability: null,
    loading: false,
    error: null,
    async initialize(workspacePath: string, providerOrSkillsService: LCodeProvider | ISkillsService, maybeSkillsService?: ISkillsService, workspaceIdentity?: string) {
        const currentState = get();
        const hasProvider = typeof providerOrSkillsService === "string";
        const provider = normalizeAgentProviderToLCodeAgent(hasProvider ? providerOrSkillsService : LCODE_AGENT_PROVIDER);
        const skillsService = hasProvider ? maybeSkillsService : providerOrSkillsService;
        const normalizedWorkspaceIdentity = workspaceIdentity?.trim() || null;
        if (!skillsService) {
            set({
                workspacePath,
                workspaceIdentity: normalizedWorkspaceIdentity,
                provider,
                loading: false,
                error: "skillsService is required",
                loadedWorkspacePath: workspacePath,
                loadedWorkspaceIdentity: normalizedWorkspaceIdentity,
                loadedProvider: provider,
            });
            return;
        }
        const hasCachedSkills = currentState.skills.length > 0 &&
            currentState.loadedWorkspacePath === workspacePath &&
            currentState.loadedWorkspaceIdentity === normalizedWorkspaceIdentity &&
            currentState.loadedProvider === provider;
        set({
            workspacePath,
            workspaceIdentity: normalizedWorkspaceIdentity,
            provider,
            skills: hasCachedSkills ? currentState.skills : [],
            capability: hasCachedSkills ? currentState.capability : null,
            loading: !hasCachedSkills,
            error: null,
        });
        try {
            const result = await loadSkillsOnce(workspacePath, provider, skillsService, normalizedWorkspaceIdentity ?? undefined);
            set({
                skills: result.skills,
                capability: result.capability,
                loading: false,
                loadedWorkspacePath: workspacePath,
                loadedWorkspaceIdentity: normalizedWorkspaceIdentity,
                loadedProvider: provider,
            });
        }
        catch (error) {
            logger.error("[skills] initialize failed", { workspacePath, provider, error: error instanceof Error ? error.message : String(error), });
            set({
                loading: false,
                error: error instanceof Error ? error.message : String(error),
                loadedWorkspacePath: workspacePath,
                loadedWorkspaceIdentity: normalizedWorkspaceIdentity,
                loadedProvider: provider,
            });
        }
    },
    async refresh(skillsService: ISkillsService, workspaceIdentity?: string) {
        const workspacePath = get().workspacePath;
        if (!workspacePath) {
            return;
        }
        const workspaceIdentityFromState = workspaceIdentity?.trim() || get().workspaceIdentity || undefined;
        const provider = normalizeAgentProviderToLCodeAgent(get().provider);
        const hasCachedSkills = get().skills.length > 0;
        set({ loading: !hasCachedSkills, error: null });
        inFlightSkillLoads.delete(getSkillLoadKey(workspacePath, provider, workspaceIdentityFromState));
        try {
            const result = await loadSkillsOnce(workspacePath, provider, skillsService, workspaceIdentityFromState);
            set({
                skills: result.skills,
                capability: result.capability,
                loading: false,
                loadedWorkspacePath: workspacePath,
                loadedWorkspaceIdentity: workspaceIdentityFromState ?? null,
                loadedProvider: provider,
            });
        }
        catch (error) {
            logger.error("[skills] refresh failed", { workspacePath, provider, error: error instanceof Error ? error.message : String(error), });
            set({
                loading: false,
                error: error instanceof Error ? error.message : String(error),
                loadedWorkspacePath: workspacePath,
                loadedWorkspaceIdentity: workspaceIdentityFromState ?? null,
                loadedProvider: provider,
            });
        }
    },
    async setEnabled(skillId: string, providerOrEnabled: LCodeProvider | boolean, scopeOrSkillsService: SkillSummary["scope"] | ISkillsService, enabledOrSkillsService?: boolean | ISkillsService, maybeSkillsService?: ISkillsService, workspaceIdentity?: string) {
        const workspacePath = get().workspacePath;
        if (!workspacePath) {
            return;
        }
        const workspaceIdentityFromState = workspaceIdentity?.trim() || get().workspaceIdentity || undefined;
        const legacyCall = typeof providerOrEnabled === "boolean";
        const provider = normalizeAgentProviderToLCodeAgent(legacyCall ? get().provider : providerOrEnabled);
        const scope = legacyCall ? undefined : (scopeOrSkillsService as SkillSummary["scope"]);
        const enabled = legacyCall ? providerOrEnabled : (enabledOrSkillsService as boolean);
        const skillsService = legacyCall
            ? (scopeOrSkillsService as ISkillsService)
            : maybeSkillsService;
        if (!skillsService) {
            set({ error: "skillsService is required" });
            return;
        }
        try {
            await skillsService.setEnabled({
                workspacePath,
                workspaceIdentity: workspaceIdentityFromState,
                provider,
                ...(scope ? { scope } : {}),
                skillId,
                enabled,
            });
            await get().refresh(skillsService, workspaceIdentityFromState);
        }
        catch (error) {
            set({ error: error instanceof Error ? error.message : String(error), });
        }
    },
}));
type SkillStoreE2EBridge = typeof useSkillStore;
declare global {
    interface Window { __skillStoreE2E?: SkillStoreE2EBridge; }
}
if (shouldExposeE2EStoreBridge()) {
    window.__skillStoreE2E = useSkillStore;
}
