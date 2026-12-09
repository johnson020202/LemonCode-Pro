import type { LCodeProvider } from "@lcode/shared";
import { GlmMonochromeIcon } from "@/components/ui/GlmMonochromeIcon.js";
export function renderProviderCliIcon(_provider: LCodeProvider = "glm", className?: string) {
  return <GlmMonochromeIcon className={className} />;
}
