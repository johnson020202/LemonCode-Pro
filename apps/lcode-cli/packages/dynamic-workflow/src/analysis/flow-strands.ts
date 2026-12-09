import { UNPHASED_ID } from "./constants.js";
import type { PhaseInfo } from "./causality-order.js";
import type { Src } from "./flow-graph.js";
interface StrandPark {
  alongside: (phase: string, regions: readonly string[]) => string[];
  discard: () => void;
  drain: () => Src[];
  join: (regions: readonly string[]) => Src[];
  park: (region: string, exits: readonly Src[], phases: readonly string[]) => void;
}
export function createStrandPark(phases: readonly PhaseInfo[]): StrandPark {
  const parked = new Map<string, { exits: Src[]; phases: readonly string[] }>();
  const rank = new Map<string, number>(phases.map((phase, index) => [phase.id, index + 1]));
  rank.set(UNPHASED_ID, 0);
  const at = (id: string): number => rank.get(id) ?? rank.size;
  return {
    alongside: (phase, regions) => {
      const enclosing = new Set(regions);
      const running = new Set<string>();
      for (const [region, strand] of parked) {
        if (enclosing.has(region)) continue;
        for (const id of strand.phases) if (id !== phase) running.add(id);
      }
      return [...running].sort((a, b) => at(a) - at(b));
    },
    discard: () => parked.clear(),
    drain: () => {
      const out = [...parked.values()].flatMap((strand) => strand.exits);
      parked.clear();
      return out;
    },
    join: (regions) => {
      const out: Src[] = [];
      for (const region of regions) {
        const strand = parked.get(region);
        if (strand === undefined) continue;
        parked.delete(region);
        out.push(...strand.exits);
      }
      return out;
    },
    park: (region, exits, phaseIds) => {
      parked.set(region, { exits: [...exits], phases: [...phaseIds] });
    },
  };
}
