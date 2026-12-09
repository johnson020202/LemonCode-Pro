import { cn } from "@/components/lib/utils.js";
import appLogoUrl from "@/assets/app-logo.svg";
export function WindowsTopLeftLogo({ className, imageClassName, }: { className?: string; imageClassName?: string; }) {
    return (<div className={cn("absolute left-1 top-1 mt-px ml-px z-20 flex h-12 items-center px-3 [app-region:drag]", className)}>
      <img src={appLogoUrl} alt="LCode" className={cn("pointer-events-none size-5 select-none", imageClassName)} draggable={false}/>
    </div>);
}
