import { z } from "zod";
import { modelSelectionSchema } from "@lcode/shared/model-selection";
import { completeModelConfigDataSchema, modelConfigDataSchema } from "@lcode/shared/model-config";
import { parsePersonalModelConfigRules, parsePersonalProviderConfigMap, extractManualModelConfig, manualModelConfigSchema, type ProviderConfigLayerUpdate } from "@lcode/provider";
const CURRENT_SCHEMA_VERSION = 1 as const;
type ProviderConfigFileMigration = (input: unknown) => unknown;
const migrations: ReadonlyMap<number, ProviderConfigFileMigration> = new Map();
const storedProviderConfigSchema = z
    .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    config: z
        .object({
        providerOrder: z.array(z.string().min(1)).optional(),
        providerConfigRules: z.unknown(),
        modelConfigRules: z.unknown(),
        defaultModelSelection: modelSelectionSchema.optional(),
    })
        .strict(),
})
    .strict();
export class UnsupportedProviderConfigVersionError extends Error {
    readonly version: number | null;
    constructor(message: string, version: number | null) {
        super(message);
        this.name = "UnsupportedProviderConfigVersionError";
        this.version = version;
    }
}
export function decodeProviderConfigFile(input: unknown): ProviderConfigLayerUpdate {
    let candidate = input;
    let version = readSchemaVersion(candidate);
    if (version === null) {
        throw new UnsupportedProviderConfigVersionError("Provider Config \u7F3A\u5C11 schemaVersion", null);
    }
    if (version > CURRENT_SCHEMA_VERSION) {
        throw new UnsupportedProviderConfigVersionError(`Provider Config schemaVersion ${version} 高于当前支持的 ${CURRENT_SCHEMA_VERSION}`, version);
    }
    while (version < CURRENT_SCHEMA_VERSION) {
        const migration = migrations.get(version);
        if (!migration) {
            throw new UnsupportedProviderConfigVersionError(`缺少 Provider Config schemaVersion ${version} 到 ${version + 1} 的迁移器`, version);
        }
        candidate = migration(candidate);
        const nextVersion = requireSchemaVersion(candidate);
        if (nextVersion !== version + 1) {
            throw new Error(`Provider Config 迁移器必须从 schemaVersion ${version} 迁移到 ${version + 1}`);
        }
        version = nextVersion;
    }
    const parsed = storedProviderConfigSchema.parse(candidate);
    return Object.freeze({
        providers: parsePersonalProviderConfigMap(parsed.config.providerConfigRules),
        models: parsePersonalModelConfigRules(normalizeLegacyManualRules(parsed.config.modelConfigRules)),
        providerOrder: parsed.config.providerOrder,
        ...(parsed.config.defaultModelSelection === undefined
            ? {}
            : { defaultModelSelection: parsed.config.defaultModelSelection }),
    });
}
const legacyCompleteManualSchema = completeModelConfigDataSchema.extend({ enabled: modelConfigDataSchema.shape.enabled, });
const legacyEditableManualSchema = manualModelConfigSchema.extend({
    properties: manualModelConfigSchema.shape.properties.extend({ requiresMfjsToolSchema: completeModelConfigDataSchema.shape.properties.shape.requiresMfjsToolSchema, }),
});
function normalizeLegacyManualRules(input: unknown): unknown {
    if (!isRecord(input) || !Array.isArray(input.manualProviderModelRules))
        return input;
    return {
        ...input,
        manualProviderModelRules: input.manualProviderModelRules.map((rule: unknown) => {
            if (!isRecord(rule) || manualModelConfigSchema.safeParse(rule.config).success)
                return rule;
            const legacy = z
                .union([legacyCompleteManualSchema, legacyEditableManualSchema])
                .safeParse(rule.config);
            return legacy.success ? { ...rule, config: extractManualModelConfig(legacy.data) } : rule;
        }),
    };
}
export function encodeProviderConfigFile(update: ProviderConfigLayerUpdate) {
    return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        config: {
            ...(update.providerOrder === undefined ? {} : { providerOrder: update.providerOrder }),
            providerConfigRules: { providerRules: update.providers.toJSON() },
            modelConfigRules: update.models.toPersonalJSON(),
            ...(update.defaultModelSelection === undefined
                ? {}
                : { defaultModelSelection: update.defaultModelSelection }),
        },
    };
}
function readSchemaVersion(input: unknown): number | null {
    if (!isRecord(input) || !("schemaVersion" in input))
        return null;
    const version = input.schemaVersion;
    if (!Number.isInteger(version) || (version as number) < 0) {
        throw new UnsupportedProviderConfigVersionError("Provider Config schemaVersion \u5FC5\u987B\u662F\u975E\u8D1F\u6574\u6570", null);
    }
    return version as number;
}
function requireSchemaVersion(input: unknown): number {
    const version = readSchemaVersion(input);
    if (version === null) {
        throw new UnsupportedProviderConfigVersionError("Provider Config \u8FC1\u79FB\u5668\u5FC5\u987B\u4EA7\u751F\u7248\u672C\u5316\u6587\u4EF6", null);
    }
    return version;
}
function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === "object" && input !== null && !Array.isArray(input);
}
