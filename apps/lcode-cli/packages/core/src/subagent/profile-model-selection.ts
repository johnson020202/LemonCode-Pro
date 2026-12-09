import { parseSubagentMarkdownSelection, type ModelSelection } from "@lcode/shared";
export function resolveProfileModelSelection(frontmatter: Record<string, unknown>): ModelSelection | undefined {
    return parseSubagentMarkdownSelection(frontmatter);
}
