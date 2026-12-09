import { z } from "zod";
export const onboardingOccupationSchema = z.string().min(1).nullable();
export const onboardingInterfaceModeSchema = z.enum(["coding", "office"]).nullable();
export const onboardingRecordEntrySchema = z.object({
  userId: z.string().min(1).nullable(),
  occupation: onboardingOccupationSchema,
  interfaceMode: onboardingInterfaceModeSchema,
  memoryEnabled: z.boolean().nullable(),
  proactiveSuggestionsEnabled: z.boolean().nullable(),
  completedAt: z.string().min(1),
  uploadState: z.literal("pending"),
});
export const onboardingRecordFileSchema = z.object({ version: z.literal(1), deviceMid: z.string().min(1), entries: z.array(onboardingRecordEntrySchema), });
export type OnboardingRecordEntry = z.infer<typeof onboardingRecordEntrySchema>;
export type OnboardingRecordEntryInput = Omit<OnboardingRecordEntry, "userId" | "uploadState">;
export type OnboardingRecordFile = z.infer<typeof onboardingRecordFileSchema>;
