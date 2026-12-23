import { describe, it, expect } from "vitest";
import {
  getRuledLinePattern,
  GENERATION_LINE_GAP,
} from "@/components/view/tree-view/GenerationLines";
import {
  GENERATION_LINE_GAP_STEP,
  getGenerationLineGap,
  getGenerationLineGapForSpacing,
  getGenerationRowGap,
  getGenerationLineSpacing,
  GENERATION_LINE_SPACING_OPTIONS,
} from "@/utils/generationLineSpacing";

describe("getRuledLinePattern", () => {
  it("scales the gap by the zoom level", () => {
    expect(getRuledLinePattern([0, 0, 1], 500).scaledGap).toBe(500);
    expect(getRuledLinePattern([0, 0, 2], 500).scaledGap).toBe(1000);
    expect(getRuledLinePattern([0, 0, 0.5], 500).scaledGap).toBe(250);
  });

  it("falls back to a 1px gap when the scaled gap would be zero", () => {
    expect(getRuledLinePattern([0, 0, 0], 500).scaledGap).toBe(1);
  });

  it("offsets vertically by the panned y within one gap", () => {
    // zoom 1, gap 500, panned 600 -> 600 % 500 = 100
    expect(getRuledLinePattern([0, 600, 1], 500).offsetY).toBe(100);
    expect(getRuledLinePattern([0, 500, 1], 500).offsetY).toBe(0);
  });

  it("applies a flow-space phase (scaled by zoom) so lines sit on node centers", () => {
    expect(getRuledLinePattern([0, 0, 1], 500, 72.5).offsetY).toBe(72.5);
    expect(getRuledLinePattern([0, 0, 2], 500, 72.5).offsetY).toBe(145);
  });

  it("exposes the default generation gap", () => {
    expect(GENERATION_LINE_GAP).toBe(250);
  });

  it("limits named spacing choices to snap-grid multiples", () => {
    expect(GENERATION_LINE_SPACING_OPTIONS).toHaveLength(5);
    expect(getGenerationLineSpacing(undefined)).toBe("s");
    expect(getGenerationLineGap(null)).toBeNull();
    expect(getGenerationLineGapForSpacing("none")).toBeNull();
    expect(
      GENERATION_LINE_SPACING_OPTIONS.filter(
        (option) => option.gap !== null,
      ).every((option) => option.gap % GENERATION_LINE_GAP_STEP === 0),
    ).toBe(true);
    expect(getGenerationLineGap(510)).toBe(GENERATION_LINE_GAP);
  });

  it("spaces generations so that each one lands on a line", () => {
    expect(getGenerationRowGap(undefined)).toBe(250);
    expect(getGenerationRowGap(null)).toBe(250);
    expect(getGenerationRowGap(125)).toBe(250);
    expect(getGenerationRowGap(375)).toBe(375);
    expect(getGenerationRowGap(500)).toBe(500);
  });
});
