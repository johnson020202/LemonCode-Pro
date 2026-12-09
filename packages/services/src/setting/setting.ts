import type { AppSettings } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface ISettingService {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>, expectedAccountSettings?: Pick<AppSettings, "providerFamilyDomain" | "providerFamilyConnectionSelections">): Promise<void>;
    updateDataBaseDir(newDir: string | undefined): Promise<void>;
    ensureDefaultProject(homedir: string): Promise<{ path: string; created: boolean; }>;
}
export const ISettingService = createServiceDescriptor<ISettingService>(ServiceChannels.Setting);
