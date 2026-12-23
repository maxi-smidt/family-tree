import { BRANCH_KEYS, type Branch } from "@/lib/family-graph/familyGraph";

/** The four categorical colours, in their fixed order. */
export const SLOT_COLORS = [
  "var(--viz-a)",
  "var(--viz-b)",
  "var(--viz-c)",
  "var(--viz-d)",
] as const;
export const NEUTRAL_COLOR = "var(--viz-neutral)";

export function branchColor(branch: Branch): string {
  return branch === "joined"
    ? NEUTRAL_COLOR
    : SLOT_COLORS[BRANCH_KEYS.indexOf(branch)];
}

/** A colour laid thinly over the card, for areas with text on them. */
export function tint(color: string, percent: number): string {
  return `color-mix(in oklab, ${color} ${percent}%, var(--card))`;
}
