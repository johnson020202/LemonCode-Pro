import type { LCodePluginMarketplaceSummary } from "@lcode/shared";
export function resolveMarketplaceDisplayName(marketplaceId: string, marketplaces: readonly LCodePluginMarketplaceSummary[]): string {
    const matched = marketplaces.find((marketplace) => marketplace.id === marketplaceId);
    return matched?.name ?? marketplaceId;
}
