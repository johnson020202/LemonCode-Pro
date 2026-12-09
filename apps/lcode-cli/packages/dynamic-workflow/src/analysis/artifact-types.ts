import ts from "typescript";
import type { WorkflowProgram } from "../compiler/compile.js";
import type { SiteTable } from "./sites.js";
import { provisionalFanoutId } from "./domain.js";
export interface ArtifactTypes { siteType: Map<string, string>; joinPortTypes: Map<string, (string | undefined)[]>; }
const FORMAT_FLAGS = ts.TypeFormatFlags.NoTruncation;
const UNINFORMATIVE = new Set<string>(["any", "unknown", "never", "void"]);
const FANOUT_UNWRAP_CAP = 8;
export function computeArtifactTypes(workflow: WorkflowProgram, table: SiteTable): ArtifactTypes {
  const checker = workflow.program.getTypeChecker();
  const siteType = new Map<string, string>();
  const joinPortTypes = new Map<string, (string | undefined)[]>();
  const renderRaw = (type: ts.Type): string => checker.typeToString(type, undefined, FORMAT_FLAGS);
  const render = (type: ts.Type | undefined): string | undefined => {
    if (type === undefined) return undefined;
    const text = renderRaw(type);
    return UNINFORMATIVE.has(text) ? undefined : text;
  };
  const set = (id: string, type: ts.Type | undefined): void => {
    const text = render(type);
    if (text !== undefined) siteType.set(id, text);
  };
  const awaitedOf = (node: ts.Node): ts.Type | undefined =>
    checker.getAwaitedType(checker.getTypeAtLocation(node));
  const arrayElement = (type: ts.Type): ts.Type | undefined => {
    const name = (type as ts.TypeReference).target?.symbol?.name;
    if (name !== "Array" && name !== "ReadonlyArray") return undefined;
    const args = checker.getTypeArguments(type as ts.TypeReference);
    return args.length > 0 ? args[0] : undefined;
  };
  const fanoutType = (call: ts.Node): string | undefined => {
    const whole = awaitedOf(call);
    if (whole === undefined) return undefined;
    const wholeText = render(whole);
    let type = whole;
    let depth = 0;
    while (depth < FANOUT_UNWRAP_CAP) {
      const element = arrayElement(type);
      if (element === undefined) break;
      type = checker.getAwaitedType(element) ?? element;
      depth += 1;
    }
    if (depth === 0) return wholeText;
    const elementText = render(type);
    if (elementText === undefined) return wholeText;
    const base = /\s[|&]\s/.test(elementText) ? `(${elementText})` : elementText;
    return `${base}${"[]".repeat(depth)}`;
  };
  for (const site of table.asks) {
    const typeArg = site.call.typeArguments?.[0];
    const type = typeArg !== undefined ? checker.getTypeFromTypeNode(typeArg) : awaitedOf(site.call);
    set(site.id, type);
  }
  for (const site of table.worldReads) set(site.id, awaitedOf(site.call));
  for (const site of table.joins) {
    set(site.id, awaitedOf(site.call));
    if (site.arg !== undefined && ts.isArrayLiteralExpression(site.arg)) {
      joinPortTypes.set(
        site.id,
        site.arg.elements.map((element) => render(awaitedOf(element))),
      );
    }
  }
  for (const cand of table.iterations) {
    if (cand.form !== "array-method" || cand.call === undefined) continue;
    const text = fanoutType(cand.call);
    if (text !== undefined) siteType.set(provisionalFanoutId(cand.order), text);
  }
  return { joinPortTypes, siteType };
}
