import { cn } from "@/components/lib/utils.js";
import type { ThemeOption } from "@/useTheme.js";
export function ThemeSwatch({ option, className, }: { option: ThemeOption; className?: string; }) {
    if (option.base === "dynamic") {
        return (<span aria-hidden className={cn("relative inline-block size-4 shrink-0 overflow-hidden rounded-full border border-border", className)}>
        <span className="absolute inset-y-0 left-0 w-1/2" style={{ backgroundColor: option.swatch.bg }}/>
        <span className="absolute inset-y-0 right-0 w-1/2" style={{ backgroundColor: option.swatch.fg }}/>
      </span>);
    }
    return (<span aria-hidden className={cn("relative inline-block size-4 shrink-0 overflow-hidden rounded-full border border-border", className)} style={{ backgroundColor: option.swatch.bg }}>
      
      <span className="absolute -right-1.5 -top-1.5 size-3.5 rounded-full opacity-90" style={{ backgroundColor: option.swatch.fg }}/>
      <span className="absolute bottom-0 left-0 size-1.5 rounded-full" style={{ backgroundColor: option.swatch.primary }}/>
    </span>);
}
