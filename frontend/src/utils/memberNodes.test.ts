import { describe, expect, it } from "vitest";
import { Node } from "@xyflow/react";
import { Member } from "@/types/member";
import { buildMemberNodes, memberCardHandles } from "./memberNodes";

const member = (id: string, x = 0, y = 0): Member =>
  ({ id, position: { x, y } }) as unknown as Member;

describe("buildMemberNodes", () => {
  it("keeps the measured size so React Flow never treats cards as unmeasured", () => {
    const prev: Node[] = [
      {
        id: "a",
        position: { x: 0, y: 0 },
        data: {},
        measured: { width: 220, height: 64 },
      },
    ];

    const [node] = buildMemberNodes([member("a", 300, 0)], prev);

    expect(node.position).toEqual({ x: 300, y: 0 });
    expect(node.measured).toEqual({ width: 220, height: 64 });
  });

  it("carries the selection over", () => {
    const prev: Node[] = [
      { id: "a", position: { x: 0, y: 0 }, data: {}, selected: true },
      { id: "b", position: { x: 0, y: 0 }, data: {} },
    ];

    const nodes = buildMemberNodes([member("a"), member("b")], prev);

    expect(nodes.map((n) => n.selected)).toEqual([true, false]);
  });

  it("gives new members the regular card size", () => {
    const [node] = buildMemberNodes([member("new")], []);

    expect(node.measured).toEqual({ width: 220, height: 68 });
    expect(node.type).toBe("familyMember");
  });

  it("reuses the node of a person who did not change", () => {
    const [a, b] = [member("a"), member("b")];
    const prev = buildMemberNodes([a, b], []);

    const next = buildMemberNodes([a, member("b")], prev);

    expect(next[0]).toBe(prev[0]);
    expect(next[1]).not.toBe(prev[1]);
  });

  it("rebuilds a node that was dragged away from the stored position", () => {
    const a = member("a", 100, 0);
    const [node] = buildMemberNodes([a], []);

    const [next] = buildMemberNodes(
      [a],
      [{ ...node, position: { x: 900, y: 0 } }],
    );

    expect(next.position).toEqual({ x: 100, y: 0 });
  });
});

describe("memberCardHandles", () => {
  it("matches the handles React Flow measures on a regular card", () => {
    const byId = Object.fromEntries(
      memberCardHandles().map(({ id, x, y, width, height }) => [
        id,
        [x, y, width, height],
      ]),
    );

    expect(byId).toEqual({
      top: [90, -2, 40, 6],
      left: [-2, 18, 6, 32],
      right: [216, 18, 6, 32],
      bottom: [90, 64, 40, 6],
    });
  });

  it("follows the height of a taller card", () => {
    const handles = memberCardHandles(90);

    expect(handles.find((h) => h.id === "left")?.y).toBe(29);
    expect(handles.find((h) => h.id === "bottom")?.y).toBe(86);
  });
});
