import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import appLogoUrl from "@/assets/app-logo.svg";
import { cn } from "@/components/lib/utils.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useIsOfficeMode } from "@/hooks/useInterfaceMode.js";
import { logger } from "@/logger.js";
const GREETING_BOUNDARY_HOURS = [5, 9, 12, 14, 18, 23] as const;
const GREETING_MIN_FONT_SIZE_PX = 20;
const GREETING_MAX_FONT_SIZE_PX = 30;
type ChatEmptyGreetingMessageId = "chat.empty.greeting.morningEarly" | "chat.empty.greeting.morning" | "chat.empty.greeting.noon" | "chat.empty.greeting.afternoon" | "chat.empty.greeting.evening" | "chat.empty.greeting.lateNight";
function getChatEmptyGreetingMessageId(date: Date = new Date()): ChatEmptyGreetingMessageId {
    const hour = date.getHours();
    if (hour >= 5 && hour < 9)
        return "chat.empty.greeting.morningEarly";
    if (hour >= 9 && hour < 12)
        return "chat.empty.greeting.morning";
    if (hour >= 12 && hour < 14)
        return "chat.empty.greeting.noon";
    if (hour >= 14 && hour < 18)
        return "chat.empty.greeting.afternoon";
    if (hour >= 18 && hour < 23)
        return "chat.empty.greeting.evening";
    return "chat.empty.greeting.lateNight";
}
function getNextChatEmptyGreetingDelayMs(date: Date = new Date()) {
    const candidates = GREETING_BOUNDARY_HOURS.map((hour) => {
        const boundary = new Date(date);
        boundary.setHours(hour, 0, 0, 0);
        return boundary;
    });
    const tomorrowFirstBoundary = new Date(date);
    tomorrowFirstBoundary.setDate(tomorrowFirstBoundary.getDate() + 1);
    tomorrowFirstBoundary.setHours(GREETING_BOUNDARY_HOURS[0], 0, 0, 0);
    const nextBoundary = candidates.find((candidate) => candidate.getTime() > date.getTime()) ?? tomorrowFirstBoundary;
    return Math.max(1, nextBoundary.getTime() - date.getTime());
}
function resolveGreetingFontSizePx({ availableWidthPx, naturalTextWidthPx, }: { availableWidthPx: number; naturalTextWidthPx: number; }) {
    if (!Number.isFinite(availableWidthPx) ||
        !Number.isFinite(naturalTextWidthPx) ||
        availableWidthPx <= 0 ||
        naturalTextWidthPx <= 0 ||
        availableWidthPx >= naturalTextWidthPx) {
        return GREETING_MAX_FONT_SIZE_PX;
    }
    return Math.max(GREETING_MIN_FONT_SIZE_PX, Math.min(GREETING_MAX_FONT_SIZE_PX, Math.floor(GREETING_MAX_FONT_SIZE_PX * (availableWidthPx / naturalTextWidthPx))));
}
export function ConversationDraftEmptyState({ className }: { className?: string; }) {
    const { intl } = useLCodeIntl();
    const isOfficeMode = useIsOfficeMode();
    const [greetingDate, setGreetingDate] = useState(() => new Date());
    const [greetingFontSizePx, setGreetingFontSizePx] = useState(GREETING_MAX_FONT_SIZE_PX);
    const greetingContainerRef = useRef<HTMLParagraphElement | null>(null);
    const greetingMeasurementRef = useRef<HTMLSpanElement | null>(null);
    const greeting = intl.formatMessage({ id: isOfficeMode ? "chat.empty.greeting.office" : getChatEmptyGreetingMessageId(greetingDate), });
    useEffect(() => {
        const timeout = window.setTimeout(() => {
            setGreetingDate(new Date());
        }, getNextChatEmptyGreetingDelayMs(greetingDate));
        return () => {
            window.clearTimeout(timeout);
        };
    }, [greetingDate]);
    useLayoutEffect(() => {
        const container = greetingContainerRef.current;
        const measurement = greetingMeasurementRef.current;
        if (!container || !measurement) {
            return;
        }
        let frameId: number | null = null;
        const measure = () => {
            frameId = null;
            const containerStyle = window.getComputedStyle(container);
            const horizontalPaddingPx = Number.parseFloat(containerStyle.paddingLeft) +
                Number.parseFloat(containerStyle.paddingRight);
            const availableWidthPx = Math.max(0, container.getBoundingClientRect().width - horizontalPaddingPx);
            const naturalTextWidthPx = measurement.getBoundingClientRect().width;
            const nextFontSizePx = resolveGreetingFontSizePx({ availableWidthPx, naturalTextWidthPx, });
            setGreetingFontSizePx((currentFontSizePx) => {
                if (currentFontSizePx === nextFontSizePx) {
                    return currentFontSizePx;
                }
                logger.debug("[v4-draft-greeting] \u6807\u9898\u81EA\u8EAB\u53EF\u7528\u5BBD\u5EA6\u53D8\u5316\uFF0C\u66F4\u65B0\u5B57\u53F7", {
                    availableWidthPx: Math.round(availableWidthPx),
                    naturalTextWidthPx: Math.round(naturalTextWidthPx),
                    previousFontSizePx: currentFontSizePx,
                    nextFontSizePx,
                });
                return nextFontSizePx;
            });
        };
        const scheduleMeasure = () => {
            if (frameId !== null) {
                return;
            }
            frameId = window.requestAnimationFrame(measure);
        };
        measure();
        if (typeof ResizeObserver === "undefined") {
            window.addEventListener("resize", scheduleMeasure);
            return () => {
                if (frameId !== null) {
                    window.cancelAnimationFrame(frameId);
                }
                window.removeEventListener("resize", scheduleMeasure);
            };
        }
        const observer = new ResizeObserver(scheduleMeasure);
        observer.observe(container);
        observer.observe(measurement);
        return () => {
            if (frameId !== null) {
                window.cancelAnimationFrame(frameId);
            }
            observer.disconnect();
        };
    }, [greeting]);
    return (<div className={cn("relative mb-10 flex w-full max-w-2xl flex-col items-center justify-center gap-6 text-foreground sm:mb-8", className)}>
      <div aria-hidden="true" className={cn("pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[min(60vw,20rem)] -mt-10", "-translate-x-1/2 -translate-y-1/2 text-foreground-subtlest")}>
        <LCodeEmptyStateLogo className="h-full w-full"/>
      </div>
      <p ref={greetingContainerRef} data-v4-draft-greeting="true" style={{ "--v4-draft-greeting-font-size": `${greetingFontSizePx}px`, } as CSSProperties} className={cn("relative z-10 w-full px-4 text-center font-medium text-foreground", "text-[length:var(--v4-draft-greeting-font-size)]/[1.2]")}>
        <span ref={greetingMeasurementRef} aria-hidden="true" className="pointer-events-none invisible absolute whitespace-nowrap text-3xl/[1.2]">
          {greeting}
        </span>
        <span>{greeting}</span>
      </p>
    </div>);
}
function LCodeEmptyStateLogo({ className }: { className?: string; }) {
    return (<img aria-hidden="true" className={cn(className, "object-contain opacity-[0.12] dark:opacity-[0.16]", "[-webkit-mask-image:linear-gradient(to_bottom,black_0%,transparent_78%,transparent_100%)]", "[-webkit-mask-repeat:no-repeat] [-webkit-mask-size:100%_100%]", "[mask-image:linear-gradient(to_bottom,black_0%,transparent_78%,transparent_100%)]", "[mask-repeat:no-repeat] [mask-size:100%_100%]")} data-v4-draft-logo="v12" src={appLogoUrl} alt=""/>);
}
