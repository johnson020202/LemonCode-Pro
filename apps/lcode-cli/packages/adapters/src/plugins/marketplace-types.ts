import type { PluginDiagnostic, PluginStoreListing } from "@lcode/contracts";
import type { PluginComponentGroup } from "./plugin-components.js";
import type { AtomicDirectoryActivation } from "./atomic-directory.js";
export type MarketplaceSource =
  | { source: "url"; headers?: Record<string, string>; url: string }
  | { path?: string; ref?: string; repo: string; source: "github"; sparsePaths?: string[] }
  | { path?: string; ref?: string; source: "git"; sparsePaths?: string[]; url: string }
  | { package: string; source: "npm" }
  | { source: "file"; path: string }
  | { source: "directory"; path: string }
  | { hostPattern: string; source: "hostPattern" }
  | { pathPattern: string; source: "pathPattern" }
  | { source: "settings"; marketplace: PluginMarketplaceManifest };
export interface PluginMarketplaceEntry {
  name: string;
  category?: string;
  description?: string;
  version?: string;
  source?: unknown;
  cachePath?: string;
  dependencies?: string[];
  strict?: boolean;
  tags?: string[];
  listing?: PluginStoreListing;
  raw: Record<string, unknown>;
}
export interface PluginMarketplaceManifest {
  name: string;
  description?: string;
  plugins: PluginMarketplaceEntry[];
  allowCrossMarketplaceDependenciesOn?: string[];
  pluginRoot?: string;
  featured?: string[];
  raw: Record<string, unknown>;
}
export interface KnownMarketplaceRecord {
  id: string;
  source: MarketplaceSource;
  name: string;
  description?: string;
  addedAt: string;
  lastUpdated?: string;
  lastRefreshFailure?: MarketplaceRefreshFailure;
  pluginCount: number;
  cacheTransactionId?: string;
}
export interface MarketplaceRefreshFailure { code: PluginDiagnostic["code"]; failedAt: string; message: string; }
export interface InstalledPluginRecord {
  id: string;
  name: string;
  marketplace: string;
  version: string;
  installPath: string;
  installedAt: string;
  updatedAt?: string;
  scope: "user" | "workspace";
  dependencies?: string[];
  source?: unknown;
  cacheTransactionId?: string;
}
export interface InstalledPluginsState { version: 1; plugins: InstalledPluginRecord[]; }
export interface MarketplaceInstallResult { closure: string[]; installed: InstalledPluginRecord[]; }
export interface PluginValidationDiagnostic {
  code: PluginDiagnostic["code"];
  message: string;
  path?: string;
  pluginId?: string;
  severity: PluginDiagnostic["severity"];
}
export interface DescribeMarketplacePluginResult {
  components: PluginComponentGroup[];
  diagnostics: PluginValidationDiagnostic[];
  metadata?: PluginManifestDisplayMetadata;
}
export interface PluginManifestDisplayMetadata { author?: string; authorUrl?: string; homepage?: string; version?: string; }
export interface KnownMarketplaceActivation { finalize: () => void; rollback: () => Promise<void>; }
export interface LoadMarketplaceResult { cleanup?: () => Promise<void>; manifest: PluginMarketplaceManifest; sourceRoot?: string; }
export interface ResolvedPluginSourceRoot { cleanup?: () => Promise<void>; path: string; }
export interface CachedMarketplacePluginResult { activation?: AtomicDirectoryActivation; record: InstalledPluginRecord; }
