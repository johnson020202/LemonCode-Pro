import type { ScriptLoc } from "../compiler/compile.js";
import type { TaintOcc } from "./domain.js";
import type { OrderTrace } from "./causality-order.js";
import type { NamePattern } from "./types.js";
export interface CoreAskSite {
    optional?: true;
    id: string;
    order: number;
    label: string;
    labelPattern?: NamePattern;
    loc: ScriptLoc;
    within?: string;
}
export interface CoreSimpleSite { id: string; order: number; label: string; loc: ScriptLoc; within?: string; }
export interface CoreActorSite { id: string; order: number; loc: ScriptLoc; name?: string; namePattern?: NamePattern; within?: string; }
export interface CoreFanoutSite { id: string; order: number; label: string; loc: ScriptLoc; within?: string; cardinality?: number; }
export interface CoreSites {
    asks: CoreAskSite[];
    worldReads: CoreSimpleSite[];
    joins: CoreSimpleSite[];
    actors: CoreActorSite[];
    fanouts: CoreFanoutSite[];
}
export interface CoreFacts {
    askData: Map<string, TaintOcc[]>;
    askActor: Map<string, TaintOcc[]>;
    worldReadData: Map<string, TaintOcc[]>;
    joinIn: Map<string, TaintOcc[]>;
    fanoutIn: Map<string, TaintOcc[]>;
    returnData: TaintOcc[];
}
export interface CoreTypes { siteType: Map<string, string>; joinPortTypes: Map<string, (string | undefined)[]>; }
export interface AnalysisCore { sites: CoreSites; facts: CoreFacts; trace: OrderTrace; types: CoreTypes; }
export function isActorSite(site: string): boolean {
    return site.startsWith("actor#");
}
function quote(text: string): string {
    return `"${text.replace(/"/g, "\\\"")}"`;
}
function renderPattern(pattern: NamePattern | undefined): string {
    if (pattern === undefined)
        return "";
    let out = "";
    if (pattern.head !== undefined)
        out += ` head=${quote(pattern.head)}`;
    if (pattern.tail !== undefined)
        out += ` tail=${quote(pattern.tail)}`;
    return out;
}
function at(loc: ScriptLoc): string {
    return `@${loc.line}:${loc.column}`;
}
export function serializeCore(core: AnalysisCore): string {
    return `${[
        ...renderSites(core),
        ...renderFacts(core.facts),
        ...core.trace.regions.map((region) => `region ${region.id} ${region.kind}` +
            (region.parent === undefined ? "" : ` parent=${region.parent}`) +
            (region.loc === undefined ? "" : ` ${at(region.loc)}`) +
            (region.entered ? " entered" : "") +
            (region.exhaustive ? " exhaustive" : "") +
            (region.fallthrough ? " fallthrough" : "") +
            (region.recursive ? " recursive" : "") +
            (region.detached ? " detached" : "") +
            (region.bound === undefined ? "" : ` bound=${region.bound}`) +
            (region.label === undefined ? "" : ` label=${quote(region.label)}`) +
            (region.strand ? " strand" : "")),
        ...core.trace.events.map(renderEvent),
        ...core.trace.controls.map((control) => `control ${control.region}` +
            (control.controllers.length > 0 ? ` by=${control.controllers.join(",")}` : "") +
            (control.maybeControllers.length > 0 ? ` maybe=${control.maybeControllers.join(",")}` : "")),
        ...core.trace.phases.map((phase) => `phase ${phase.id} ${quote(phase.name)} ${at(phase.loc)}`),
    ].join("\n")}\n`;
}
function renderSites(core: AnalysisCore): string[] {
    const typeOf = (id: string): string => {
        const type = core.types.siteType.get(id);
        return type === undefined ? "" : ` type=${quote(type)}`;
    };
    const withinOf = (within: string | undefined): string => within === undefined ? "" : ` within=${within}`;
    const lines: { order: number; line: string; }[] = [
        ...core.sites.asks.map((site) => ({
            line: `ask ${site.id} ${quote(site.label)}${renderPattern(site.labelPattern)} ${at(site.loc)}` +
                ` order=${site.order}${withinOf(site.within)}${typeOf(site.id)}`,
            order: site.order,
        })),
        ...core.sites.worldReads.map((site) => ({
            line: `world-read ${site.id} ${quote(site.label)} ${at(site.loc)}` +
                ` order=${site.order}${withinOf(site.within)}${typeOf(site.id)}`,
            order: site.order,
        })),
        ...core.sites.joins.map((site) => {
            const ports = core.types.joinPortTypes.get(site.id);
            const portsText = ports === undefined
                ? ""
                : ` ports=${ports.map((port) => (port === undefined ? "-" : quote(port))).join(",")}`;
            return {
                line: `join ${site.id} ${quote(site.label)} ${at(site.loc)}` +
                    ` order=${site.order}${withinOf(site.within)}${typeOf(site.id)}${portsText}`,
                order: site.order,
            };
        }),
        ...core.sites.actors.map((site) => ({
            line: `actor ${site.id}${site.name === undefined ? "" : ` ${quote(site.name)}`}` +
                `${renderPattern(site.namePattern)} ${at(site.loc)} order=${site.order}${withinOf(site.within)}`,
            order: site.order,
        })),
        ...core.sites.fanouts.map((site) => ({
            line: `fan-out ${site.id} ${quote(site.label)} ${at(site.loc)}` +
                ` order=${site.order}${withinOf(site.within)}` +
                `${site.cardinality === undefined ? "" : ` count=${site.cardinality}`}${typeOf(site.id)}`,
            order: site.order,
        })),
    ];
    return lines.sort((a, b) => a.order - b.order).map((entry) => entry.line);
}
function renderFacts(facts: CoreFacts): string[] {
    const occText = (occ: TaintOcc): string => `${occ.site} ${occ.exact ? "exact" : "inexact"}${occ.port === undefined ? "" : ` port=${occ.port}`}`;
    const group = (kind: string, map: Map<string, TaintOcc[]>): string[] => {
        const entries = [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
        const lines: string[] = [];
        for (const [sink, occs] of entries) {
            for (const occ of occs)
                lines.push(`fact ${kind} ${sink} <- ${occText(occ)}`);
        }
        return lines;
    };
    return [
        ...group("ask-data", facts.askData),
        ...group("ask-actor", facts.askActor),
        ...group("world-read-data", facts.worldReadData),
        ...group("join-in", facts.joinIn),
        ...group("fan-out-in", facts.fanoutIn),
        ...facts.returnData.map((occ) => `fact return <- ${occText(occ)}`),
    ];
}
function renderEvent(event: OrderTrace["events"][number]): string {
    const chain = (regions: readonly string[]): string => regions.length === 0 ? "" : ` in=${regions.join(">")}`;
    if (event.at === "issue") {
        return `issue ${event.step}${chain(event.regions)} phase=${event.phase}`;
    }
    if (event.at === "settle") {
        return ("settle" +
            (event.maybe ? " maybe" : "") +
            (event.steps.length === 0 ? "" : ` ${event.steps.join(",")}`) +
            chain(event.regions) +
            (event.joins === undefined || event.joins.length === 0
                ? ""
                : ` joins=${event.joins.join(",")}`));
    }
    if (event.at === "mark")
        return `mark ${event.phase}${chain(event.regions)}`;
    if (event.at === "jump") {
        return `jump ${event.kind} ${event.target}${chain(event.regions)} phase=${event.phase}`;
    }
    return `spawn ${event.actor}${chain(event.regions)}`;
}
