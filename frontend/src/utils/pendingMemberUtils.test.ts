import { describe, expect, it } from "vitest";
import { freeMemberPosition, nextMemberPosition } from "./pendingMemberUtils";

describe("nextMemberPosition", () => {
  const anchor = { x: 100, y: 200 };

  it("child placement: y+200", () => {
    expect(nextMemberPosition(anchor, "child")).toEqual({ x: 100, y: 400 });
  });

  it("parent placement: y-200", () => {
    expect(nextMemberPosition(anchor, "parent")).toEqual({ x: 100, y: 0 });
  });

  it("left placement: x-300", () => {
    expect(nextMemberPosition(anchor, "left")).toEqual({ x: -200, y: 200 });
  });

  it("right placement: x+300", () => {
    expect(nextMemberPosition(anchor, "right")).toEqual({ x: 400, y: 200 });
  });

  it("works at origin", () => {
    const origin = { x: 0, y: 0 };
    expect(nextMemberPosition(origin, "child")).toEqual({ x: 0, y: 200 });
    expect(nextMemberPosition(origin, "parent")).toEqual({ x: 0, y: -200 });
    expect(nextMemberPosition(origin, "left")).toEqual({ x: -300, y: 0 });
    expect(nextMemberPosition(origin, "right")).toEqual({ x: 300, y: 0 });
  });
});

describe("freeMemberPosition", () => {
  const spot = { x: 0, y: 200 };

  it("keeps a free spot", () => {
    expect(freeMemberPosition(spot, [{ x: 0, y: 0 }], "child")).toEqual(spot);
  });

  it("puts the second and third child to the right and left of the first", () => {
    const second = freeMemberPosition(spot, [spot], "child");
    expect(second).toEqual({ x: 300, y: 200 });
    expect(freeMemberPosition(spot, [spot, second], "child")).toEqual({
      x: -300,
      y: 200,
    });
  });

  it("counts a card that only partly covers the spot", () => {
    expect(freeMemberPosition(spot, [{ x: 100, y: 225 }], "child")).toEqual({
      x: -300,
      y: 200,
    });
  });

  it("keeps moving outwards on the side it was asked for", () => {
    const taken = [
      { x: 0, y: 200 },
      { x: -300, y: 200 },
    ];
    expect(freeMemberPosition(spot, taken, "left")).toEqual({
      x: -600,
      y: 200,
    });
    expect(freeMemberPosition(spot, taken, "right")).toEqual({
      x: 300,
      y: 200,
    });
  });
});
