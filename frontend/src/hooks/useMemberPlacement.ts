import {
  Dispatch,
  MouseEvent,
  PointerEvent,
  SetStateAction,
  useEffect,
} from "react";
import type { Node, ReactFlowInstance } from "@xyflow/react";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import type { Member } from "@/types/member";
import { snapToGrid } from "@/utils/gridUtils";

interface UseMemberPlacementOptions {
  /** The person to place, or null when nobody is being placed. */
  memberId: string | null;
  members: Member[];
  hiddenNodeIds: ReadonlySet<string>;
  rfInstance: ReactFlowInstance | null;
  setNodes: Dispatch<SetStateAction<Node[]>>;
  /** Called with the chosen spot, or without one to keep the suggested spot. */
  onFinish: (position?: { x: number; y: number }) => void;
  /** Called when the person is no longer in the tree. */
  onGone: () => void;
}

/**
 * Attach a person's card to the pointer until a click on the canvas places it.
 * Dragging still pans and the wheel still zooms, so any spot can be reached.
 *
 * Returns the handlers for the element around the canvas.
 */
export const useMemberPlacement = ({
  memberId,
  members,
  hiddenNodeIds,
  rfInstance,
  setNodes,
  onFinish,
  onGone,
}: UseMemberPlacementOptions) => {
  const member = memberId ? members.find((m) => m.id === memberId) : undefined;
  const isGone = memberId !== null && !member;
  const isHidden = memberId !== null && hiddenNodeIds.has(memberId);

  const moveCard = (position: { x: number; y: number }) =>
    setNodes((nodes) =>
      nodes.map((node) =>
        node.id === memberId &&
        (node.position.x !== position.x || node.position.y !== position.y)
          ? { ...node, position }
          : node,
      ),
    );

  /** The grid spot that centres the card on the pointer. */
  const spotAt = (event: MouseEvent, instance: ReactFlowInstance) => {
    const pointer = instance.screenToFlowPosition(
      { x: event.clientX, y: event.clientY },
      { snapToGrid: false },
    );
    return snapToGrid({
      x: pointer.x - NODE_WIDTH / 2,
      y: pointer.y - NODE_HEIGHT / 2,
    });
  };

  useEffect(() => {
    if (isGone) onGone();
    // Their branch is collapsed, so there is no card to place.
    else if (isHidden) onFinish();
  });

  useEffect(() => {
    if (!member) return;
    const keepSuggestedSpot = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      moveCard(member.position);
      onFinish();
    };
    window.addEventListener("keydown", keepSuggestedSpot);
    return () => window.removeEventListener("keydown", keepSuggestedSpot);
  });

  if (!member || !rfInstance) return {};
  return {
    onPointerMove: (event: PointerEvent) => moveCard(spotAt(event, rfInstance)),
    onClickCapture: (event: MouseEvent) => {
      // The toolbar and the other panels keep working.
      if (!(event.target as Element).closest(".react-flow__pane")) return;
      event.stopPropagation();
      const spot = spotAt(event, rfInstance);
      moveCard(spot);
      onFinish(spot);
    },
  };
};
