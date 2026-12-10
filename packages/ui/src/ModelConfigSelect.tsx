import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.js";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select.js";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip.js";
import { AlertCircle, CheckIcon, ChevronDownIcon, LoaderIcon, PackageIcon } from "lucide-react";
import { TID_CHAT_MODEL_SELECT_GROUP, TID_CHAT_MODEL_SELECT_ITEM, TID_CHAT_MODEL_SELECT_TRIGGER, testId } from "@lcode/shared";
import { isCoarseTouchDevice, shouldRestoreChatInputFocusAfterPickerClose } from "@/lib/pickerFocus.js";
import { RollingToolbarLabel } from "@/chat-input-toolbar/RollingToolbarLabel.js";
import { ModelInputCapabilityBadge } from "@/components/ModelInputCapabilityBadge.js";
export interface ModelSelectGroupItem { key: string; value: string; name: string; badgeLabel?: string; supportsVisionInput?: boolean; }
export interface ModelSelectConnectionOption {
    key: string;
    label: string;
    badgeLabel?: string;
    value: string;
    providerId: string;
    familyId: string;
    mode: "oauth" | "apiKey";
    disabled?: boolean;
}
export interface ModelSelectGroup {
    key: string;
    label: string;
    labelBadge?: string;
    directItems?: boolean;
    selectedOptionKey?: string;
    connectionOptions?: ModelSelectConnectionOption[];
    items: ModelSelectGroupItem[];
}
export interface ModelSelectFooterAction { key: string; label: string; selected?: boolean; onSelect?: () => void; }
const EMPTY_MODEL_SELECT_FOOTER_ACTIONS: readonly ModelSelectFooterAction[] = [];
const NARROW_VIEWPORT_MEDIA_QUERY = "(max-width: 639px)";
export const MODEL_CONFIG_SELECT_BADGE_CLASS_NAME = "shrink-0 rounded-full bg-surface px-1 py-px text-ui-xs font-medium leading-normal text-foreground-subtle";
function useIsNarrowViewport(override?: boolean): boolean {
    const [matches, setMatches] = useState<boolean>(() => {
        if (override !== undefined) {
            return override;
        }
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
            return false;
        }
        return window.matchMedia(NARROW_VIEWPORT_MEDIA_QUERY).matches;
    });
    useEffect(() => {
        if (override !== undefined) {
            setMatches(override);
            return;
        }
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
            return;
        }
        const media = window.matchMedia(NARROW_VIEWPORT_MEDIA_QUERY);
        setMatches(media.matches);
        const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
    }, [override]);
    return override ?? matches;
}
function shouldShowModelProviderLevel(modelGroups: readonly ModelSelectGroup[]): boolean {
    return modelGroups.length > 0;
}
function isFamilyConnectionGroup(group: Pick<ModelSelectGroup, "connectionOptions" | "key" | "labelBadge">): boolean {
    return (group.key.startsWith("family:") ||
        Boolean(group.labelBadge?.trim()) ||
        (group.connectionOptions?.length ?? 0) > 0);
}
function shouldRenderModelGroupSeparator(previousGroup: Pick<ModelSelectGroup, "connectionOptions" | "key" | "labelBadge"> | undefined, currentGroup: Pick<ModelSelectGroup, "connectionOptions" | "key" | "labelBadge">): boolean {
    if (!previousGroup) {
        return false;
    }
    return isFamilyConnectionGroup(previousGroup) || isFamilyConnectionGroup(currentGroup);
}
function isModelSelectGroupSelected(group: Pick<ModelSelectGroup, "items">, normalizedValue: string): boolean {
    return group.items.some((item) => item.value === normalizedValue);
}
function getModelTriggerLabelClassName({ labelVisibilityClassName, triggerLabelClassName, }: { labelVisibilityClassName: string | undefined; triggerLabelClassName?: string; }): string {
    if (triggerLabelClassName?.trim()) {
        return triggerLabelClassName;
    }
    return cn("min-w-0 text-left", labelVisibilityClassName);
}
interface ModelConfigSelectProps {
    modelGroups: readonly ModelSelectGroup[];
    normalizedValue: string;
    triggerLabel: string;
    triggerLabelPrefix?: string;
    triggerLabelValue?: string;
    triggerLabelPrefixClassName?: string;
    showManageModelsAction: boolean;
    lockReasonMessage: string;
    isItemLocked: (candidateValue: string) => boolean;
    onValueChange: (value: string) => void;
    onConnectionValueChange?: (option: ModelSelectConnectionOption) => void;
    disabled?: boolean;
    tooltipTitle?: string;
    guideTooltipTitle?: ReactNode;
    guideTooltipOpen?: boolean;
    onGuideTooltipDismiss?: () => void;
    shortcutLabel?: string;
    triggerRef?: RefObject<HTMLSpanElement | null>;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    openRequestKey?: number;
    pendingLabel?: string | null;
    pending?: boolean;
    labelVisibilityClassName?: string;
    indicatorClassName?: string;
    triggerClassName?: string;
    triggerIconClassName?: string;
    triggerLabelClassName?: string;
    triggerTestId?: string;
    formatTriggerLabel?: (label: string) => string;
    showProviderLevel?: boolean;
    providerSubmenuClassName?: string;
    footerActions?: readonly ModelSelectFooterAction[];
    manageModelsLabel?: string;
    onManageModels?: () => void;
    focusSelectorOnClose?: string | null;
    contentSide?: "top" | "bottom" | "left" | "right";
    contentAlign?: "start" | "center" | "end";
    leadingItems?: readonly ModelSelectGroupItem[];
    triggerBadge?: ReactNode;
    forceAccordionGroups?: boolean;
}
export const ModelConfigSelect = memo(function ModelConfigSelectComponent({ modelGroups, normalizedValue, triggerLabel, triggerLabelPrefix, triggerLabelValue, triggerLabelPrefixClassName, showManageModelsAction, lockReasonMessage, isItemLocked, onValueChange, onConnectionValueChange, disabled, tooltipTitle, guideTooltipTitle, guideTooltipOpen = false, onGuideTooltipDismiss, shortcutLabel, triggerRef, open: controlledOpen, onOpenChange, openRequestKey = 0, pendingLabel, pending, labelVisibilityClassName = "hidden @xl/composer:inline-flex", indicatorClassName, triggerClassName, triggerIconClassName = "hidden", triggerLabelClassName: customTriggerLabelClassName, triggerTestId = TID_CHAT_MODEL_SELECT_TRIGGER, formatTriggerLabel, showProviderLevel, providerSubmenuClassName, footerActions = EMPTY_MODEL_SELECT_FOOTER_ACTIONS, manageModelsLabel, onManageModels, focusSelectorOnClose = "[data-testid=\"chat-input\"]", contentSide = "top", contentAlign = "start", leadingItems, triggerBadge, forceAccordionGroups, }: ModelConfigSelectProps) {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const open = controlledOpen ?? uncontrolledOpen;
    const useInlineAccordionGroups = useIsNarrowViewport(forceAccordionGroups);
    const [expandedGroupKeys, setExpandedGroupKeys] = useState<ReadonlySet<string>>(() => new Set());
    const lastOpenRequestKeyRef = useRef(openRequestKey);
    const hasSelectableModel = modelGroups.length > 0;
    const shouldShowProviderLevel = showProviderLevel ?? shouldShowModelProviderLevel(modelGroups);
    const triggerDisplayLabel = triggerLabel;
    const renderedTriggerDisplayLabel = formatTriggerLabel?.(triggerDisplayLabel) ?? triggerDisplayLabel;
    const renderedPendingLabel = pendingLabel && formatTriggerLabel ? formatTriggerLabel(pendingLabel) : pendingLabel;
    const currentTriggerLabel = pending && renderedPendingLabel ? renderedPendingLabel : renderedTriggerDisplayLabel;
    const currentTriggerTitle = pending && pendingLabel ? pendingLabel : triggerDisplayLabel;
    const triggerLabelClassName = getModelTriggerLabelClassName({ labelVisibilityClassName, triggerLabelClassName: customTriggerLabelClassName, });
    const handlePopoverOpenChange = useCallback((nextOpen: boolean) => {
        if (controlledOpen === undefined) {
            setUncontrolledOpen(nextOpen);
        }
        onOpenChange?.(nextOpen);
    }, [controlledOpen, onOpenChange]);
    useEffect(() => {
        if (!open || !useInlineAccordionGroups) {
            return;
        }
        const selectedGroup = modelGroups.find((group) => !group.directItems && isModelSelectGroupSelected(group, normalizedValue));
        const defaultGroup = selectedGroup ?? modelGroups.find((group) => !group.directItems && group.items.length > 0);
        if (!defaultGroup) {
            return;
        }
        setExpandedGroupKeys((current) => {
            if (selectedGroup && !current.has(selectedGroup.key)) {
                return new Set([selectedGroup.key]);
            }
            if (current.size === 0) {
                return new Set([defaultGroup.key]);
            }
            return current;
        });
    }, [modelGroups, normalizedValue, open, useInlineAccordionGroups]);
    const toggleGroupExpanded = useCallback((groupKey: string) => {
        setExpandedGroupKeys((current) => {
            const next = new Set(current);
            if (next.has(groupKey)) {
                next.delete(groupKey);
            }
            else {
                next.add(groupKey);
            }
            return next;
        });
    }, []);
    useEffect(() => {
        if (openRequestKey <= 0 || openRequestKey === lastOpenRequestKeyRef.current) {
            return;
        }
        lastOpenRequestKeyRef.current = openRequestKey;
        if (disabled) {
            return;
        }
        handlePopoverOpenChange(true);
        triggerRef?.current?.focus();
    }, [disabled, handlePopoverOpenChange, openRequestKey, triggerRef]);
    const handleModelValueChange = useCallback((nextValue: string) => {
        onValueChange(nextValue);
    }, [onValueChange]);
    const triggerAriaLabel = useMemo(() => {
        return pending && pendingLabel ? pendingLabel : (tooltipTitle ?? currentTriggerTitle);
    }, [currentTriggerTitle, pending, pendingLabel, tooltipTitle]);
    const renderModelItem = useCallback((item: ModelSelectGroupItem) => {
        const itemLocked = isItemLocked(item.value);
        const itemSelected = item.value === normalizedValue;
        const itemKey = item.key;
        const commonProps = {
            "data-model-option-locked": itemLocked ? "true" : undefined,
            "data-model-option-selected": itemSelected ? "true" : undefined,
            "data-testid": testId(TID_CHAT_MODEL_SELECT_ITEM, item.value),
            "data-checked": itemSelected ? "true" : undefined,
        } as const;
        const content = (<>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
            {/* 手机上不能声明 touch-pan-x：touch-action:pan-x 会吞掉从模型名上开始的竖向滑动，
                表现为选模型时列表上下滑动不灵敏。保持默认 touch-action，由浏览器按手势方向判定。 */}
            <span className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:overflow-hidden sm:truncate" title={item.name}>
              {item.name}
            </span>
            {item.badgeLabel ? (<span className={MODEL_CONFIG_SELECT_BADGE_CLASS_NAME}>{item.badgeLabel}</span>) : null}
            {item.supportsVisionInput ? <ModelInputCapabilityBadge /> : null}
          </span>
          {itemLocked ? (<TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex size-4 items-center justify-center rounded-full text-foreground-subtlest hover:text-foreground-subtle" onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                }} onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                }}>
                    <AlertCircle className="size-4"/>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="right" align="center" sideOffset={6}>
                  {lockReasonMessage}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>) : null}
          {itemLocked && itemSelected ? (<CheckIcon className="size-4 text-foreground-subtle"/>) : null}
        </>);
        if (itemLocked) {
            return (<DropdownMenuItem key={itemKey} {...commonProps} className="min-h-8 max-sm:min-h-10 cursor-not-allowed gap-2 px-2 text-ui-base text-foreground-subtlest data-[highlighted]:text-foreground-subtlest" onSelect={(event) => event.preventDefault()}>
            {content}
          </DropdownMenuItem>);
        }
        return (<DropdownMenuRadioItem key={itemKey} {...commonProps} value={item.value} className="min-h-8 max-sm:min-h-10 gap-2 pl-2 pr-8 text-ui-base" onSelect={() => {
                handleModelValueChange(item.value);
                handlePopoverOpenChange(false);
            }}>
          {content}
        </DropdownMenuRadioItem>);
    }, [ handleModelValueChange, handlePopoverOpenChange, isItemLocked, lockReasonMessage, normalizedValue, ]);
    const renderModelItems = useCallback((items: readonly ModelSelectGroupItem[]) => (<DropdownMenuRadioGroup value={normalizedValue}>
        {items.map((item) => renderModelItem(item))}
      </DropdownMenuRadioGroup>), [normalizedValue, renderModelItem]);
    const renderGroupLabel = useCallback((group: ModelSelectGroup, options: { mutedLabel?: boolean; } = {}) => (<span className="min-w-0 flex-1 items-center gap-1.5 text-left inline-flex">
        <span className={cn("min-w-0 whitespace-normal break-words text-ui-base", options.mutedLabel && "text-foreground-subtle")} title={group.label}>
          {group.label}
        </span>
        {group.labelBadge ? (<span className={MODEL_CONFIG_SELECT_BADGE_CLASS_NAME}>{group.labelBadge}</span>) : null}
      </span>), []);
    const renderProviderConnectionHeader = useCallback((group: ModelSelectGroup) => {
        const options = group.connectionOptions ?? [];
        if (options.length > 0) {
            const selectedOptionKey = group.selectedOptionKey ?? options[0]?.key;
            const selectedConnection = options.find((option) => option.key === selectedOptionKey) ?? options[0];
            return (<div className="flex min-h-8 items-center gap-2 px-2 py-1">
            <span className="min-w-0 flex-1 truncate text-left text-ui-sm font-medium text-foreground-subtlest" title={group.label}>
              {group.label}
            </span>
            <Select value={selectedOptionKey} onValueChange={(nextKey) => {
                    const option = options.find((candidate) => candidate.key === nextKey);
                    if (!option) {
                        return;
                    }
                    onConnectionValueChange?.(option);
                }}>
              <SelectTrigger size="xs" variant="outline" className="min-w-0 shrink-0 gap-0.5 rounded-full pr-1.5 text-ui-sm text-foreground-subtle [&_svg]:size-3" data-testid={testId(TID_CHAT_MODEL_SELECT_GROUP, group.key)} data-model-provider-key={group.key} onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <span className="max-w-28 truncate">
                  {selectedConnection?.badgeLabel ?? selectedConnection?.label ?? group.label}
                </span>
              </SelectTrigger>
              <SelectContent align="end" position="popper" className="w-max min-w-40 max-w-72" onCloseAutoFocus={(event) => event.preventDefault()}>
                {options.map((option) => (<SelectItem key={option.key} value={option.key} data-model-connection-option={option.key}>
                    {option.label}
                  </SelectItem>))}
              </SelectContent>
            </Select>
          </div>);
        }
        return null;
    }, [onConnectionValueChange]);
    const renderedFooterActions = useMemo<ModelSelectFooterAction[]>(() => {
        const actions = [...footerActions];
        if (showManageModelsAction && manageModelsLabel) {
            actions.push({ key: "manage-models", label: manageModelsLabel, onSelect: onManageModels, });
        }
        return actions;
    }, [footerActions, manageModelsLabel, onManageModels, showManageModelsAction]);
    const modelTrigger = (<DropdownMenuTrigger asChild>
      <Button type="button" variant="ghost" size="default" disabled={disabled} data-chat-toolbar-popover-trigger="true" data-testid={triggerTestId} data-model-current-value={normalizedValue} aria-label={triggerAriaLabel} onClick={guideTooltipOpen ? onGuideTooltipDismiss : undefined} className={cn("w-fit justify-between gap-1 rounded-lg pl-2 pr-1.5 text-ui-base whitespace-nowrap", triggerClassName)}>
        <PackageIcon className={cn("pointer-events-none size-4 shrink-0 text-current", triggerIconClassName)} aria-hidden="true"/>
        <span className={triggerLabelClassName} title={currentTriggerTitle}>
          <RollingToolbarLabel label={currentTriggerLabel} prefix={pending ? undefined : triggerLabelPrefix} prefixClassName={triggerLabelPrefixClassName} value={pending ? undefined : triggerLabelValue}/>
        </span>
        {triggerBadge}
        {pending ? (<LoaderIcon className="pointer-events-none size-3.5 animate-spin text-foreground"/>) : null}
        {!pending && (<ChevronDownIcon className={cn("pointer-events-none size-3.5 text-foreground-subtle", indicatorClassName)}/>)}
      </Button>
    </DropdownMenuTrigger>);
    return (<DropdownMenu open={open} onOpenChange={handlePopoverOpenChange}>
      {tooltipTitle ? (<ControlHintTooltip title={guideTooltipOpen && guideTooltipTitle ? guideTooltipTitle : tooltipTitle} shortcut={guideTooltipOpen ? undefined : shortcutLabel} triggerRef={triggerRef} open={guideTooltipOpen ? true : undefined} className={guideTooltipOpen ? "bg-background py-0.5 pr-0.5 pl-2" : undefined}>
          {modelTrigger}
        </ControlHintTooltip>) : (modelTrigger)}
      {open ? (<DropdownMenuContent className={cn(shouldShowProviderLevel
                ? useInlineAccordionGroups
                    ? "w-[min(22rem,calc(100vw-1.5rem))] max-h-[min(80dvh,34rem)] overflow-y-auto"
                    : "w-max min-w-48 max-w-[calc(100vw-2rem)]"
                : "w-48 max-h-72 overflow-y-auto")} align={contentAlign} side={contentSide} onCloseAutoFocus={(event) => {
                if (!focusSelectorOnClose) {
                    return;
                }
                event.preventDefault();
                if (!shouldRestoreChatInputFocusAfterPickerClose({ isCoarseTouchDevice: isCoarseTouchDevice(), })) {
                    return;
                }
                const input = document.querySelector<HTMLElement>(focusSelectorOnClose);
                input?.focus();
            }}>
          {leadingItems !== undefined && leadingItems.length > 0 ? (<>
              {renderModelItems(leadingItems)}
              {hasSelectableModel ? <DropdownMenuSeparator /> : null}
            </>) : null}
          {hasSelectableModel && shouldShowProviderLevel
                ? modelGroups.map((group, index) => {
                    const groupSeparator = shouldRenderModelGroupSeparator(modelGroups[index - 1], group) ? (<DropdownMenuSeparator />) : null;
                    if (group.directItems) {
                        return (<Fragment key={group.key}>
                      {groupSeparator}
                      <div>
                        <DropdownMenuLabel className="flex min-h-8 items-center px-2 py-1" data-testid={testId(TID_CHAT_MODEL_SELECT_GROUP, group.key)} data-model-provider-key={group.key}>
                          {renderGroupLabel(group)}
                        </DropdownMenuLabel>
                        {renderProviderConnectionHeader(group)}
                        <DropdownMenuRadioGroup value={normalizedValue}>
                          {group.items.map((item) => renderModelItem(item))}
                        </DropdownMenuRadioGroup>
                      </div>
                    </Fragment>);
                    }
                    const groupSelected = isModelSelectGroupSelected(group, normalizedValue);
                    if (useInlineAccordionGroups) {
                        const isExpanded = expandedGroupKeys.has(group.key);
                        return (<Fragment key={group.key}>
                      {groupSeparator}
                      <div>
                        <DropdownMenuItem className="min-h-8 gap-2 px-2 font-medium" data-testid={testId(TID_CHAT_MODEL_SELECT_GROUP, group.key)} data-model-provider-key={group.key} data-model-provider-selected={groupSelected ? "true" : undefined} data-model-provider-expanded={isExpanded ? "true" : undefined} aria-expanded={isExpanded} onSelect={(event) => {
                                event.preventDefault();
                                toggleGroupExpanded(group.key);
                            }}>
                          {renderGroupLabel(group)}
                          {groupSelected ? (<CheckIcon className="size-4 shrink-0 text-foreground-subtle"/>) : null}
                          <ChevronDownIcon className={cn("size-4 shrink-0 text-foreground-subtle transition-transform", !isExpanded && "-rotate-90")} aria-hidden="true"/>
                        </DropdownMenuItem>
                        {isExpanded ? (<div className="ml-2 border-l border-border/60 pl-2">
                            {renderModelItems(group.items)}
                          </div>) : null}
                      </div>
                    </Fragment>);
                    }
                    return (<Fragment key={group.key}>
                    {groupSeparator}
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="min-h-8" data-testid={testId(TID_CHAT_MODEL_SELECT_GROUP, group.key)} data-model-provider-key={group.key} data-model-provider-selected={groupSelected ? "true" : undefined}>
                        {renderGroupLabel(group)}
                        {groupSelected ? (<CheckIcon className="size-4 text-foreground-subtle"/>) : null}
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className={cn("max-h-[min(18rem,var(--radix-dropdown-menu-content-available-height))]", providerSubmenuClassName ??
                            "w-max min-w-[min(12rem,var(--radix-dropdown-menu-content-available-width))] max-w-(--radix-dropdown-menu-content-available-width)")}>
                        {renderModelItems(group.items)}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </Fragment>);
                })
                : hasSelectableModel
                    ? renderModelItems(modelGroups[0]?.items ?? [])
                    : null}
          {renderedFooterActions.length > 0 ? (<div className="sticky bottom-0 z-10 bg-menu after:absolute after:left-0 after:top-full after:h-1 after:w-full after:bg-menu after:content-['']">
              {hasSelectableModel ? <DropdownMenuSeparator /> : null}
              {renderedFooterActions.map((action) => (<DropdownMenuItem key={action.key} className="min-h-8 gap-2 px-2" data-model-footer-action={action.key} data-model-footer-action-selected={action.selected ? "true" : undefined} onSelect={() => {
                        handlePopoverOpenChange(false);
                        action.onSelect?.();
                    }}>
                  <span className="min-w-0 flex-1 truncate">{action.label}</span>
                  {action.selected ? <CheckIcon className="size-4 text-foreground-subtle"/> : null}
                </DropdownMenuItem>))}
            </div>) : null}
        </DropdownMenuContent>) : null}
    </DropdownMenu>);
});
