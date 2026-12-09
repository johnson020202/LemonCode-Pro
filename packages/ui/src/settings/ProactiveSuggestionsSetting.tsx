import { useState } from "react";
import { Switch } from "@/components/ui/switch.js";
import { toast } from "@/components/ui/toast.js";
import { useIsOfficeMode } from "@/hooks/useInterfaceMode.js";
import { useOnboardingRecordService } from "@/hooks/useOnboardingRecordService.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { SettingsRow } from "@/settings/SettingsPageParts.js";
export function ProactiveSuggestionsSetting() {
    const { intl } = useLCodeIntl();
    const { settings, update } = useSettings();
    const onboardingRecordService = useOnboardingRecordService();
    const isOfficeMode = useIsOfficeMode();
    const [saving, setSaving] = useState(false);
    const setSuggestions = async (enabled: boolean) => {
        setSaving(true);
        try {
            await update({ proactiveSuggestionsEnabled: enabled });
            await onboardingRecordService
                ?.updateRecordPreferences({ proactiveSuggestionsEnabled: enabled })
                .catch((cause: unknown) => {
                logger.warn("[settings] \u56DE\u5199\u5F15\u5BFC\u8BB0\u5F55\u5931\u8D25", { error: String(cause) });
            });
        }
        catch (error) {
            logger.warn("[settings] \u66F4\u65B0\u4E3B\u52A8\u4EFB\u52A1\u63A8\u8350\u5931\u8D25", { error: String(error) });
            toast(intl.formatMessage({ id: "chat.officeSuggestions.saveError" }));
        }
        finally {
            setSaving(false);
        }
    };
    return (<SettingsRow label={intl.formatMessage({ id: "chat.officeSuggestions.setting" })} description={intl.formatMessage({ id: "chat.officeSuggestions.settingDescription" })} control={<Switch checked={isOfficeMode && settings?.proactiveSuggestionsEnabled === true} disabled={!isOfficeMode || saving || !settings} onCheckedChange={setSuggestions} aria-label={intl.formatMessage({ id: "chat.officeSuggestions.setting" })}/>}/>);
}
