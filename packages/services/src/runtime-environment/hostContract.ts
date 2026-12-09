import type { RuntimeConsumerAcquireParams, RuntimeConsumerReference, RuntimeConsumerReleaseParams, RuntimeConsumerReleaseResult, RuntimeConsumerSessionDeletionParams, RuntimeEnvironmentScope } from "@lcode/shared";
export interface RuntimeEnvironmentResolveRequest extends RuntimeEnvironmentScope {
    environmentId: string;
    consumer: string;
    expectedRevision?: number;
    expectedManifestDigest?: string;
    bindingId?: string;
    cwd?: string;
}
export interface ResolvedProjectExecutionContext {
    environmentId: string;
    revision: number;
    manifestDigest: string;
    executionScope: RuntimeEnvironmentScope;
    cwd: string;
    toolPaths: Readonly<Record<string, string>>;
    envOverlay: { base?: "inherit" | "empty"; set?: Record<string, string>; unset?: string[]; };
    resourceLeaseToken: string;
}
export interface RuntimeEnvironmentExecutionResolver {
    resolveContext(params: RuntimeEnvironmentResolveRequest): Promise<ResolvedProjectExecutionContext>;
    resolveContextForCwd(params: { cwd: string; consumer: string; workspaceIdentity?: string; }): Promise<ResolvedProjectExecutionContext | null>;
}
export interface RuntimeEnvironmentConsumerAuthority {
    acquire(params: RuntimeConsumerAcquireParams): Promise<RuntimeConsumerReference>;
    release(params: RuntimeConsumerReleaseParams): Promise<RuntimeConsumerReleaseResult>;
    releaseSessionsAfterDeletion(params: RuntimeConsumerSessionDeletionParams): Promise<RuntimeConsumerReleaseResult>;
    migrateSessions?(params: RuntimeEnvironmentScope & {
        bindingId: string;
        fromEnvironmentId: string;
        toEnvironmentId: string;
        revision: number;
        oldRevision?: number;
        sessionIds: string[];
    }): Promise<void>;
}
