import { describe, expect, it } from "vitest";
import { getSmoothStepPath, Position } from "@xyflow/react";
import { isDashed, splitEdgePath } from "./edgePath";

describe("isDashed", () => {
  it("knows solid from dashed lines", () => {
    expect(["0", "", undefined, null, "0,0"].map(isDashed)).toEqual(
      Array(5).fill(false),
    );
    expect(["5,5", "2 4", 3].map(isDashed)).toEqual([true, true, true]);
  });
});

describe("splitEdgePath", () => {
  it("splits a path into its lines and corners", () => {
    expect(splitEdgePath("M0 0L 0,45Q 0,50 5,50L 95,50L100 50")).toEqual([
      "M0,0L0,45",
      "M0,45Q0,50 5,50",
      "M5,50L95,50",
      "M95,50L100,50",
    ]);
  });

  it("drops corners without a size", () => {
    expect(splitEdgePath("M0 0L 0,50Q 0,50 0,50L-1e3 50")).toEqual([
      "M0,0L0,50",
      "M0,50L-1e3,50",
    ]);
  });

  it("keeps the whole route of a React Flow step path", () => {
    const [path] = getSmoothStepPath({
      sourceX: 10.5,
      sourceY: 0,
      sourcePosition: Position.Bottom,
      targetX: -4000,
      targetY: 200,
      targetPosition: Position.Top,
      borderRadius: 0,
    });

    const parts = splitEdgePath(path);

    expect(parts).toEqual([
      "M10.5,0L10.5,100",
      "M10.5,100L-4000,100",
      "M-4000,100L-4000,200",
    ]);
  });

  it("leaves curves in one piece", () => {
    const curve = "M0,0 C0,50 100,50 100,100";
    expect(splitEdgePath(curve)).toEqual([curve]);
  });
});
