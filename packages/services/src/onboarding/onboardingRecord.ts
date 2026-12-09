import type { OnboardingRecordEntry, OnboardingRecordEntryInput, OnboardingRecordFile } from "@lcode/shared";
import { ServiceChannels, type AppSettings } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface OnboardingSettingsSyncPatch {
    onboardingOccupation?: AppSettingsPatchOccupation;
    proactiveSuggestionsEnabled?: boolean;
    memoryEnabled?: boolean;
}
type AppSettingsPatchOccupation = NonNullable<AppSettings["onboardingOccupation"]>;
export interface IOnboardingRecordService {
    appendRecord(deviceMid: string, entry: OnboardingRecordEntryInput): Promise<void>;
    shouldOnboard(): Promise<boolean>;
    claimAnonymousRecord(): Promise<void>;
    getLatestEntry(): Promise<OnboardingRecordEntry | null>;
    syncSettingsFromRecord(): Promise<OnboardingSettingsSyncPatch | null>;
    updateRecordPreferences(patch: Partial<Pick<OnboardingRecordEntryInput, "memoryEnabled" | "proactiveSuggestionsEnabled">>): Promise<void>;
    getRecords(): Promise<OnboardingRecordFile | null>;
    clearRecords(): Promise<void>;
}
export interface CreateOnboardingRecordServiceOptions { loadUserId: () => Promise<string | null>; }
export type OnboardingRecordServiceFactory = (options: CreateOnboardingRecordServiceOptions) => IOnboardingRecordService;
export const IOnboardingRecordService = createServiceDescriptor<IOnboardingRecordService>(ServiceChannels.OnboardingRecord);
export type { OnboardingRecordEntry, OnboardingRecordEntryInput, OnboardingRecordFile };
