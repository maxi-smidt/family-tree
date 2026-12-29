import {
  FitBoundsOptions,
  getViewportForBounds,
  Node,
  Rect,
  SetCenterOptions,
  Viewport,
  XYPosition,
} from "@xyflow/react";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";

/**
 * Bounding box (flow coordinates) of the visible nodes.
 *
 * Hidden nodes (collapsed descendants) are skipped. Nodes that were never
 * rendered have no measured size because `onlyRenderVisibleElements` culls them,
 * so we fall back to an explicit width/height or the default card size — enough
 * to frame them. Returns null when there is nothing to frame.
 */
export function computeNodesBounds(nodes: Node[]): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const node of nodes) {
    if (node.hidden) continue;
    count += 1;
    const width = node.measured?.width ?? node.width ?? NODE_WIDTH;
    const height = node.measured?.height ?? node.height ?? NODE_HEIGHT;
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + width);
    maxY = Math.max(maxY, node.position.y + height);
  }

  if (count === 0) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * The center of the card nearest to the middle of the bounds. A tree too wide
 * for the smallest zoom shows only its middle, where nobody may stand.
 */
function middlePerson(nodes: Node[], bounds: Rect): XYPosition {
  const middle = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  let nearest = middle;
  let shortest = Infinity;
  for (const node of nodes) {
    if (node.hidden) continue;
    const center = {
      x: node.position.x + NODE_WIDTH / 2,
      y: node.position.y + NODE_HEIGHT / 2,
    };
    const distance = Math.hypot(center.x - middle.x, center.y - middle.y);
    if (distance < shortest) {
      shortest = distance;
      nearest = center;
    }
  }
  return nearest;
}

interface FitViewInstance {
  getNodes: () => Node[];
  getZoom: () => number;
  fitBounds: (bounds: Rect, options?: FitBoundsOptions) => Promise<boolean>;
  setCenter: (
    x: number,
    y: number,
    options?: SetCenterOptions,
  ) => Promise<boolean>;
}

// Margin on each side, as a share of the canvas. A bare number means pixels.
const FIT_PADDING = "8.3%";

export const MIN_ZOOM = 0.1;

/**
 * Fit the viewport to ALL nodes, including those currently culled by
 * `onlyRenderVisibleElements`. React Flow's built-in `fitView()` only frames
 * nodes it has already measured (i.e. on-screen), so on a panned/zoomed canvas
 * it appears to do nothing. We compute the full bounds from every node's stored
 * position and `fitBounds()` to them instead.
 */
export function fitViewToAllNodes(instance: FitViewInstance): void {
  const nodes = instance.getNodes();
  const bounds = computeNodesBounds(nodes);
  if (!bounds) return;
  void instance.fitBounds(bounds, { padding: FIT_PADDING }).then(() => {
    if (instance.getZoom() > MIN_ZOOM) return;
    const { x, y } = middlePerson(nodes, bounds);
    void instance.setCenter(x, y, { zoom: MIN_ZOOM });
  });
}

/**
 * The camera for a tree opened for the first time: everyone in view, but never
 * larger than life, so a tree of one or two people isn't blown up.
 */
export function openingViewport(
  nodes: Node[],
  canvas: { width: number; height: number },
): Viewport | null {
  const bounds = computeNodesBounds(nodes);
  if (!bounds) return null;
  const camera = getViewportForBounds(
    bounds,
    canvas.width,
    canvas.height,
    MIN_ZOOM,
    1,
    FIT_PADDING,
  );
  if (camera.zoom > MIN_ZOOM) return camera;
  const { x, y } = middlePerson(nodes, bounds);
  return {
    x: canvas.width / 2 - x * MIN_ZOOM,
    y: canvas.height / 2 - y * MIN_ZOOM,
    zoom: MIN_ZOOM,
  };
}
