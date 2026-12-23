import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import { RelationType } from "@/types/member";

export type PendingRelation =
  | { type: "child-of"; parentId: string }
  | { type: "parent-of"; childId: string }
  | { type: "related"; sourceId: string; relationType: RelationType }
  | { type: "child-of-union"; parent1Id: string; parent2Id: string };

interface Point {
  x: number;
  y: number;
}

/** Distance between two neighbours on the same row. */
const COLUMN_STEP = 300;

export type MemberPlacement = "child" | "parent" | "left" | "right";

/**
 * Compute the initial position for a new member relative to an anchor node.
 *
 * Offsets match the originals in FlowPanel:
 *   child  → y + 200
 *   parent → y - 200
 *   left   → x - 300
 *   right  → x + 300
 */
export function nextMemberPosition(
  anchor: { x: number; y: number },
  placement: MemberPlacement,
): { x: number; y: number } {
  switch (placement) {
    case "child":
      return { x: anchor.x, y: anchor.y + 200 };
    case "parent":
      return { x: anchor.x, y: anchor.y - 200 };
    case "left":
      return { x: anchor.x - COLUMN_STEP, y: anchor.y };
    case "right":
      return { x: anchor.x + COLUMN_STEP, y: anchor.y };
  }
}

/**
 * The spot closest to `position` on the same row that no card covers, so a
 * second parent or child doesn't land on top of the first. "left" and "right"
 * keep moving away from the person they were added to; any other placement
 * tries both sides, right first.
 */
export function freeMemberPosition(
  position: Point,
  occupied: Point[],
  placement?: MemberPlacement,
): Point {
  const isFree = (x: number) =>
    occupied.every(
      (other) =>
        Math.abs(other.x - x) >= NODE_WIDTH ||
        Math.abs(other.y - position.y) >= NODE_HEIGHT,
    );
  const sides =
    placement === "left" ? [-1] : placement === "right" ? [1] : [1, -1];

  // A card covers at most two steps of a row, so a free spot is always within
  // this range.
  for (let step = 0; step <= occupied.length * 2; step += 1) {
    for (const side of sides) {
      const x = position.x + side * step * COLUMN_STEP;
      if (isFree(x)) return { x, y: position.y };
    }
  }
  return position;
}
