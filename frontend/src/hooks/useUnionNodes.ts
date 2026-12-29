import { useMemo } from "react";
import { Node, Position } from "@xyflow/react";
import { NODE_WIDTH } from "@/constants";
import { UNION_NODE_SIZE } from "@/components/view/tree-view/node/UnionNode";
import { memberPairKey } from "@/utils/graphUtils";
import type { WorkerUnionInfo } from "@/workers/treeProcessor.types";

export interface CardPosition {
  x: number;
  y: number;
  height: number;
}

interface UnionNodeOptions {
  resolveColor: (relationType?: string) => string;
  hiddenNodeIds: ReadonlySet<string>;
  pathEdgeKeys: ReadonlySet<string>;
  hasConnectionPath: boolean;
  isConnectionMode: boolean;
}

// Pre-declare handles so React Flow's isNodeInitialized() returns true without
// waiting for DOM-based handle measurement. Without this, getEdgePosition()
// returns null and edges are invisible.
const UNION_HANDLES: Node["handles"] = [
  {
    id: "left",
    type: "target",
    position: Position.Left,
    x: 0,
    y: 0,
    width: 1,
    height: UNION_NODE_SIZE,
  },
  {
    id: "right",
    type: "source",
    position: Position.Right,
    x: 0,
    y: 0,
    width: UNION_NODE_SIZE,
    height: UNION_NODE_SIZE,
  },
  {
    id: "bottom",
    type: "source",
    position: Position.Bottom,
    x: 0,
    y: 0,
    width: UNION_NODE_SIZE,
    height: UNION_NODE_SIZE,
  },
];

/** Whether the connection being shown runs through this couple. */
function isOnConnectionPath(
  union: WorkerUnionInfo,
  pathEdgeKeys: ReadonlySet<string>,
): boolean {
  const partners = [union.partner1Id, union.partner2Id];
  return (
    pathEdgeKeys.has(memberPairKey(union.partner1Id, union.partner2Id)) ||
    union.childIds.some((childId) =>
      partners.some((parentId) =>
        pathEdgeKeys.has(memberPairKey(parentId, childId)),
      ),
    )
  );
}

/**
 * The dots between two partners that their children hang off. A dot that did
 * not move or change its look keeps its node object, so dragging one card only
 * re-renders the dots attached to it.
 */
export function useUnionNodes(
  unions: WorkerUnionInfo[],
  cardPositions: ReadonlyMap<string, CardPosition>,
  {
    resolveColor,
    hiddenNodeIds,
    pathEdgeKeys,
    hasConnectionPath,
    isConnectionMode,
  }: UnionNodeOptions,
): Node[] {
  const cache = useMemo(
    () => new Map<string, { signature: string; node: Node }>(),
    // The cache lives as long as the unions it was filled from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [unions],
  );

  return useMemo(() => {
    const nodes: Node[] = [];
    for (const union of unions) {
      const p1 = cardPositions.get(union.partner1Id);
      const p2 = cardPositions.get(union.partner2Id);
      if (!p1 || !p2) continue;

      const isConnectionPath =
        hasConnectionPath && isOnConnectionPath(union, pathEdgeKeys);
      const isConnectionDimmed =
        isConnectionMode && hasConnectionPath && !isConnectionPath;
      // Hide the union dot when a partner is collapsed away, so it does not
      // linger with dangling connector edges.
      const hidden =
        hiddenNodeIds.has(union.partner1Id) ||
        hiddenNodeIds.has(union.partner2Id);
      const color = resolveColor(union.relationType);
      const x = (p1.x + p2.x) / 2 + NODE_WIDTH / 2 - UNION_NODE_SIZE / 2;
      // Center the dot at the average mid-height of the partner cards (where
      // their side handles sit) so the connector edges run level.
      const y =
        (p1.y + p1.height / 2 + p2.y + p2.height / 2) / 2 - UNION_NODE_SIZE / 2;

      const signature = [
        x,
        y,
        color,
        hidden,
        isConnectionPath,
        isConnectionDimmed,
      ].join("|");
      const cached = cache.get(union.id);
      if (cached?.signature === signature) {
        nodes.push(cached.node);
        continue;
      }

      const node: Node = {
        id: union.id,
        type: "unionNode",
        hidden,
        position: { x, y },
        data: { ...union, color, isConnectionPath, isConnectionDimmed },
        draggable: false,
        selectable: false,
        focusable: false,
        // Pre-set dimensions so React Flow skips its ResizeObserver
        // measurement cycle and renders the node visible immediately.
        width: UNION_NODE_SIZE,
        height: UNION_NODE_SIZE,
        handles: UNION_HANDLES,
      };
      cache.set(union.id, { signature, node });
      nodes.push(node);
    }
    return nodes;
  }, [
    unions,
    cache,
    cardPositions,
    resolveColor,
    hiddenNodeIds,
    pathEdgeKeys,
    hasConnectionPath,
    isConnectionMode,
  ]);
}
