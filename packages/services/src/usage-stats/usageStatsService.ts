import type { ApiClient, AppUsageRequest, AppUsageSnapshot, CodingPlanUsageRequest, CodingPlanUsageSnapshot, CodingPlanResetOpportunityRequest, CodingPlanResetOpportunityResult, CodingPlanResetScopeRequest, CodingPlanResetStatusSnapshot, CodingPlanResetUseRequest, CodingPlanResetUseResult, UsageEntitlementRequest, UsageEntitlementSnapshot, UsageStatsRequest, UsageStatsSnapshot } from "@lcode/shared";
import { isCodingPlanModelProviderId } from "@lcode/shared";
import type { ICredentialService } from "../credential/credential.js";
import type { IAccountRequestAuthService } from "../model-provider/accountRequestAuthService.js";
import type { ILCodeAgentService } from "../lcode-agent/lcodeAgent.js";
import type { IUsageStatsService } from "./usageStats.js";
import { BigModelUsageQuotaProvider, type UsageApiAuthorizationRequest, type UsageApiAuthorization } from "./providers/bigmodelUsageQuotaProvider.js";
import type { OfficialMcpCredentialSource } from "./providers/lcodeMcpQuotaProvider.js";
interface UsageStatsServiceDependencies {
    apiClient: ApiClient;
    accountRequestAuthService: Pick<IAccountRequestAuthService, "resolveAccessCurrent" | "resolveCurrent" | "assertCurrent">;
    resolveApiAuthorization?: (request: UsageApiAuthorizationRequest) => Promise<UsageApiAuthorization | null>;
    credentialService?: Pick<ICredentialService, "load">;
    env?: NodeJS.ProcessEnv;
    lcodeAgentService: Pick<ILCodeAgentService, "getAppUsageStats">;
    officialMcpCredentialSource?: OfficialMcpCredentialSource;
}
function isCodingPlanProviderId(providerId: string | undefined): boolean {
    return Boolean(providerId && isCodingPlanModelProviderId(providerId));
}
export function createUsageStatsService(dependencies: UsageStatsServiceDependencies): IUsageStatsService {
    const quotaProvider = new BigModelUsageQuotaProvider({
        apiClient: dependencies.apiClient,
        accountRequestAuthService: dependencies.accountRequestAuthService,
        resolveApiAuthorization: dependencies.resolveApiAuthorization,
        credentialService: dependencies.credentialService,
        env: dependencies.env,
        ...(dependencies.officialMcpCredentialSource
            ? { officialMcpCredentialSource: dependencies.officialMcpCredentialSource }
            : {}),
    });
    return {
        async getAppUsageSnapshot(request: AppUsageRequest): Promise<AppUsageSnapshot> {
            return dependencies.lcodeAgentService.getAppUsageStats({ range: request.range, timeZone: request.timeZone, });
        },
        async getCodingPlanUsageSnapshot(request: CodingPlanUsageRequest): Promise<CodingPlanUsageSnapshot> {
            if (!isCodingPlanProviderId(request.preferredProviderId)) {
                throw new Error("no_bigmodel_api_key");
            }
            return quotaProvider.getCodingPlanUsageSnapshot(request);
        },
        async getCodingPlanResetStatus(request: CodingPlanResetScopeRequest): Promise<CodingPlanResetStatusSnapshot> {
            if (!isCodingPlanProviderId(request.preferredProviderId)) {
                throw new Error("no_bigmodel_api_key");
            }
            return quotaProvider.getCodingPlanResetStatus(request);
        },
        async requestCodingPlanResetOpportunity(request: CodingPlanResetOpportunityRequest): Promise<CodingPlanResetOpportunityResult> {
            if (!isCodingPlanProviderId(request.preferredProviderId)) {
                throw new Error("no_bigmodel_api_key");
            }
            return quotaProvider.requestCodingPlanResetOpportunity(request);
        },
        async useCodingPlanReset(request: CodingPlanResetUseRequest): Promise<CodingPlanResetUseResult> {
            if (!isCodingPlanProviderId(request.preferredProviderId)) {
                throw new Error("no_bigmodel_api_key");
            }
            return quotaProvider.useCodingPlanReset(request);
        },
        async markCodingPlanResetHistoryRead(request: CodingPlanResetScopeRequest): Promise<void> {
            if (!isCodingPlanProviderId(request.preferredProviderId)) {
                throw new Error("no_bigmodel_api_key");
            }
            await quotaProvider.markCodingPlanResetHistoryRead(request);
        },
        async getSnapshot(request: UsageStatsRequest): Promise<UsageStatsSnapshot> {
            return quotaProvider.getUsageStatsSnapshot(request);
        },
        async getEntitlementSnapshot(request: UsageEntitlementRequest = {}): Promise<UsageEntitlementSnapshot> {
            return quotaProvider.getSnapshotForRequest(request);
        },
    };
}
