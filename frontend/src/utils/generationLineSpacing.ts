import { GRID_SIZE } from "@/constants";

// Generation-line spacing must remain a multiple of the layout snap grid
// so the NODE_HEIGHT / 2 phase in GenerationLines keeps node centers on rules.
export const GENERATION_LINE_GAP_STEP = GRID_SIZE;

// Half the spacing used for the old 145px cards, to suit the compact 68px ones.
export const DEFAULT_GENERATION_LINE_GAP = 250;

export const GENERATION_LINE_SPACING_OPTIONS = [
  { value: "none", gap: null },
  { value: "xs", gap: 125 },
  { value: "s", gap: 250 },
  { value: "m", gap: 375 },
  { value: "l", gap: 500 },
] as const;

export type GenerationLineSpacing =
  (typeof GENERATION_LINE_SPACING_OPTIONS)[number]["value"];

export type GenerationLineGap =
  (typeof GENERATION_LINE_SPACING_OPTIONS)[number]["gap"];

export function isGenerationLineGap(gap: unknown): gap is GenerationLineGap {
  return GENERATION_LINE_SPACING_OPTIONS.some((option) => option.gap === gap);
}

export function getGenerationLineGap(gap: unknown): GenerationLineGap {
  return isGenerationLineGap(gap) ? gap : DEFAULT_GENERATION_LINE_GAP;
}

/**
 * Distance between two generations when the app places people itself: the
 * first line at least a default gap away, so everyone lands on a line. Closer
 * lines are skipped, and without lines the default applies.
 */
export function getGenerationRowGap(gap: unknown): number {
  const lineGap = getGenerationLineGap(gap) ?? DEFAULT_GENERATION_LINE_GAP;
  return Math.ceil(DEFAULT_GENERATION_LINE_GAP / lineGap) * lineGap;
}

export function getGenerationLineSpacing(gap: unknown): GenerationLineSpacing {
  const resolvedGap = getGenerationLineGap(gap);
  return (
    GENERATION_LINE_SPACING_OPTIONS.find((option) => option.gap === resolvedGap)
      ?.value ?? "s"
  );
}

export function getGenerationLineGapForSpacing(
  spacing: GenerationLineSpacing,
): GenerationLineGap {
  const option = GENERATION_LINE_SPACING_OPTIONS.find(
    (option) => option.value === spacing,
  );
  return option ? option.gap : DEFAULT_GENERATION_LINE_GAP;
}
