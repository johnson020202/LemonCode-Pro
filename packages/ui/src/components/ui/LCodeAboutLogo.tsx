import appLogoUrl from "@/assets/app-logo.svg";
import { cn } from "@/components/lib/utils.js";
export function LCodeAboutLogo({ className }: { className?: string }) {
  return <img src={appLogoUrl} alt="" className={cn("shrink-0", className)} draggable={false} />;
}
export function LCodeWordmarkLogo({ className }: { className?: string }) {
  return <img src={appLogoUrl} alt="" className={cn("shrink-0", className)} draggable={false} />;
}
