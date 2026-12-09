export interface DefaultPluginMarketplace {
  id: string;
  source: string;
  name: string;
  description: string;
  pluginCount: number;
  lastUpdated?: string;
}
export const LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID = "zcode-plugins-official";
export const DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = new Set([
  "browser-use@zcode-plugins-official",
  "image-search@zcode-plugins-official",
  "documents@zcode-plugins-official",
  "pdf@zcode-plugins-official",
  "presentations@zcode-plugins-official",
  "spreadsheets@zcode-plugins-official",
  "node-repl-host@zcode-plugins-official",
  "skill-creator@zcode-plugins-official",
  "plugin-creator@zcode-plugins-official",
  "lemon-workflow@zcode-plugins-official",
  "lemon-video-studio@zcode-plugins-official",
  "lcode-guide@zcode-plugins-official",
]);
export const DEFAULT_PLUGIN_MARKETPLACES: DefaultPluginMarketplace[] = [
  {
    id: LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
    source: "https://cdn-zcode.z.ai/lcode/official-plugin/marketplace.json",
    name: LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
    description: "Official LCode plugins marketplace: built-in and community plugins for LCode.",
    pluginCount: 0,
  },
];
export const PUBLIC_STORE_MARKETPLACE_IDS = [LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID] as const;
export function isPublicStoreMarketplaceId(id: string): boolean {
  return (PUBLIC_STORE_MARKETPLACE_IDS as readonly string[]).includes(id);
}
