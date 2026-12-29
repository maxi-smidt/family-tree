import { describe, it, expect, vi } from "vitest";
import type { Node } from "@xyflow/react";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import {
  computeNodesBounds,
  fitViewToAllNodes,
  MIN_ZOOM,
  openingViewport,
} from "./flowFit";

function node(
  partial: Partial<Node> & { id: string; position: { x: number; y: number } },
): Node {
  return { data: {}, ...partial } as Node;
}

describe("computeNodesBounds", () => {
  it("returns null when there are no nodes", () => {
    expect(computeNodesBounds([])).toBeNull();
  });

  it("returns null when every node is hidden", () => {
    expect(
      computeNodesBounds([
        node({ id: "a", position: { x: 0, y: 0 }, hidden: true }),
      ]),
    ).toBeNull();
  });

  it("falls back to the default card size for unmeasured nodes", () => {
    // Off-screen nodes culled by onlyRenderVisibleElements are never measured.
    expect(
      computeNodesBounds([node({ id: "a", position: { x: 0, y: 0 } })]),
    ).toEqual({ x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT });
  });

  it("uses measured dimensions when present", () => {
    expect(
      computeNodesBounds([
        node({
          id: "a",
          position: { x: 10, y: 20 },
          measured: { width: 100, height: 50 },
        }),
      ]),
    ).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it("spans every visible node and ignores hidden ones", () => {
    expect(
      computeNodesBounds([
        node({
          id: "a",
          position: { x: 0, y: 0 },
          measured: { width: 100, height: 100 },
        }),
        node({
          id: "b",
          position: { x: 400, y: 300 },
          measured: { width: 100, height: 100 },
        }),
        node({ id: "hidden", position: { x: 5000, y: 5000 }, hidden: true }),
      ]),
    ).toEqual({ x: 0, y: 0, width: 500, height: 400 });
  });
});

/** So far apart that the middle of the tree is empty. */
const wideTree = [
  node({ id: "a", position: { x: 0, y: 0 } }),
  node({ id: "b", position: { x: 40_000, y: 0 } }),
  node({ id: "c", position: { x: 100_000, y: 0 } }),
];

describe("fitViewToAllNodes", () => {
  function instance(nodes: Node[], zoom: number) {
    return {
      getNodes: () => nodes,
      getZoom: () => zoom,
      fitBounds: vi.fn(() => Promise.resolve(true)),
      setCenter: vi.fn(() => Promise.resolve(true)),
    };
  }

  it("goes to a person when the tree is too wide to fit", async () => {
    const flow = instance(wideTree, MIN_ZOOM);
    fitViewToAllNodes(flow);
    await Promise.resolve();

    expect(flow.setCenter).toHaveBeenCalledWith(
      40_000 + NODE_WIDTH / 2,
      NODE_HEIGHT / 2,
      { zoom: MIN_ZOOM },
    );
  });

  it("frames every node with a margin relative to the canvas size", async () => {
    const nodes = [node({ id: "a", position: { x: 0, y: 0 } })];
    const flow = instance(nodes, 1);
    const { fitBounds } = flow;

    fitViewToAllNodes(flow);
    await Promise.resolve();
    expect(flow.setCenter).not.toHaveBeenCalled();

    // A bare number would be read as pixels and leave no visible margin.
    expect(fitBounds).toHaveBeenCalledWith(
      { x: 0, y: 0, width: NODE_WIDTH, height: NODE_HEIGHT },
      { padding: expect.stringMatching(/%$/) },
    );
  });
});

describe("openingViewport", () => {
  const canvas = { width: 400, height: 800 };

  it("centres a small tree without enlarging it", () => {
    const camera = openingViewport(
      [node({ id: "a", position: { x: 5000, y: 3000 } })],
      canvas,
    );

    expect(camera).toEqual({
      x: canvas.width / 2 - (5000 + NODE_WIDTH / 2),
      y: canvas.height / 2 - (3000 + NODE_HEIGHT / 2),
      zoom: 1,
    });
  });

  it("zooms out until everyone fits", () => {
    const camera = openingViewport(
      [
        node({ id: "a", position: { x: 0, y: 0 } }),
        node({ id: "b", position: { x: 1000, y: 0 } }),
      ],
      canvas,
    )!;

    expect(camera.x).toBeGreaterThanOrEqual(0);
    expect((1000 + NODE_WIDTH) * camera.zoom + camera.x).toBeLessThanOrEqual(
      canvas.width,
    );
  });

  it("opens on a person when the tree is too wide to fit", () => {
    expect(openingViewport(wideTree, canvas)).toEqual({
      x: canvas.width / 2 - (40_000 + NODE_WIDTH / 2) * MIN_ZOOM,
      y: canvas.height / 2 - (NODE_HEIGHT / 2) * MIN_ZOOM,
      zoom: MIN_ZOOM,
    });
  });

  it("has nothing to show for an empty tree", () => {
    expect(openingViewport([], canvas)).toBeNull();
  });
});
