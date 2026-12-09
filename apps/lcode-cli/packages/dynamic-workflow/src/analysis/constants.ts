export type RegionKind = "seq" | "parallel" | "loop" | "fanout" | "branch" | "shared";
export type StructuralRegionKind = "choice" | "call" | "try" | "attempt" | "catch" | "finally";
export type TraceRegionKind = RegionKind | StructuralRegionKind;
const STRUCTURAL_REGION_KINDS: ReadonlySet<string> = new Set<StructuralRegionKind>([ "choice", "call", "try", "attempt", "catch", "finally", ]);
export function isStructuralRegionKind(kind: TraceRegionKind): kind is StructuralRegionKind {
  return STRUCTURAL_REGION_KINDS.has(kind);
}
export const UNPHASED_ID = "unphased";
export type JumpKind = "continue" | "break" | "return" | "throw" | "recur";
