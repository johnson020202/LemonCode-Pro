import type { ISettingService } from "@lcode/services";
import { type ProviderFamilyConnectionSelectionSettings, type ProviderFamilyDomain } from "@lcode/shared";
export function resolveLogoutProviderFamilyDomain(params: { currentDomain: ProviderFamilyDomain | null | undefined; }): ProviderFamilyDomain | null {
    void params;
    return null;
}
export async function setProviderFamilyDomain(settingService: Pick<ISettingService, "get" | "update">, domain: ProviderFamilyDomain): Promise<void> {
    const currentSettings = await settingService.get();
    await settingService.update({
        providerFamilyDomain: domain,
        providerFamilyDomainUpdatedAt: Date.now(),
        providerFamilyDomainMigrated: true,
        providerFamilyConnectionSelections: buildOAuthProviderFamilySelections(domain, currentSettings.providerFamilyConnectionSelections),
    });
}
function buildOAuthProviderFamilySelections(domain: ProviderFamilyDomain, currentSelections: ProviderFamilyConnectionSelectionSettings | null | undefined): ProviderFamilyConnectionSelectionSettings {
    return { ...currentSelections, [domain]: { kind: "individual-coding-plan" }, };
}
