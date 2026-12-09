import type { OrderEvent, OrderRegion, OrderTrace } from "./causality-order.js";
export interface RegionNode { type: "region"; region: OrderRegion; children: TreeNode[]; first: number; }
export interface LeafNode { type: "leaf"; event: OrderEvent; index: number; }
export type TreeNode = RegionNode | LeafNode;
export function buildTree(trace: OrderTrace): { root: RegionNode; byId: Map<string, RegionNode> } {
  const byId = new Map<string, RegionNode>();
  for (const region of trace.regions) {
    byId.set(region.id, { children: [], first: Number.POSITIVE_INFINITY, region, type: "region" });
  }
  for (const region of trace.regions) {
    if (region.parent === undefined) continue;
    byId.get(region.parent)?.children.push(byId.get(region.id) as RegionNode);
  }
  trace.events.forEach((event, index) => {
    const home = event.regions[event.regions.length - 1] ?? trace.root;
    byId.get(home)?.children.push({ event, index, type: "leaf" });
  });
  const firstOf = (node: TreeNode): number => (node.type === "leaf" ? node.index : node.first);
  const order = (node: TreeNode): number => {
    if (node.type === "leaf") return node.index;
    for (const child of node.children) node.first = Math.min(node.first, order(child));
    node.children.sort((a, b) => firstOf(a) - firstOf(b));
    return node.first;
  };
  const root = byId.get(trace.root) as RegionNode;
  order(root);
  return { byId, root };
}
