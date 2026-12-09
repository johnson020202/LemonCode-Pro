import { createContext, useContext } from "react";
export const ComposerStatusBarSlotContext = createContext<HTMLDivElement | null>(null);
export function useComposerStatusBarSlot(): HTMLDivElement | null {
  return useContext(ComposerStatusBarSlotContext);
}
