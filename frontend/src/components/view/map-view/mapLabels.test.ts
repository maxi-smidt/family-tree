import { describe, expect, it } from "vitest";
import { labelBox } from "./mapLabels";

describe("atlas labels", () => {
  const town = { x: 95, y: 60, w: 10, h: 10 };
  const right = { x: 110, y: 57, w: 60, h: 16 };
  const left = { x: 30, y: 57, w: 60, h: 16 };
  it("tries the other side when a place or a control is in the way", () => {
    expect(labelBox(town, 60, 16, [town], 200, 140)).toEqual(right);
    expect(labelBox(town, 60, 16, [town, right], 200, 140)).toEqual(left);
  });
  it("keeps labels inside the map and avoids arrows when possible", () => {
    expect(labelBox(town, 60, 16, [town], 150, 140)).toEqual(left);
    expect(labelBox(town, 60, 16, [town], 200, 140, [right])).toEqual(left);
    const arrow = { x: 70, y: 61, w: 9, h: 8 };
    expect(labelBox(town, 60, 16, [town], 150, 140, [arrow])).toMatchObject({
      y: 40,
    });
  });
  it("leaves a dot without a label when no name fits", () => {
    expect(
      labelBox(town, 76, 16, [{ x: 0, y: 0, w: 200, h: 140 }], 200, 140),
    ).toBeUndefined();
    expect(labelBox(town, 220, 16, [town], 200, 140)).toBeUndefined();
  });
});
