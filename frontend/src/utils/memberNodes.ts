import { Node, Position } from "@xyflow/react";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import { Member } from "@/types/member";

const HANDLE_LENGTH = 40;
const SIDE_HANDLE_LENGTH = 32;
const HANDLE_THICKNESS = 6;
// Handles are centred on the inside of the card's 1px border.
const HANDLE_INSET = 1 - HANDLE_THICKNESS / 2;

const handlesByHeight = new Map<number, NonNullable<Node["handles"]>>();

/**
 * Where the four connection points of a person card sit, matching the
 * `<Handle>`s in FamilyNode.
 *
 * React Flow can only leave a card out of the page when it knows the card's
 * size and handles. Without them it renders every person of the tree once,
 * just to measure them, which blocks a large tree for seconds on opening.
 */
export function memberCardHandles(
  height = NODE_HEIGHT,
): NonNullable<Node["handles"]> {
  let handles = handlesByHeight.get(height);
  if (!handles) {
    const horizontal = {
      x: (NODE_WIDTH - HANDLE_LENGTH) / 2,
      width: HANDLE_LENGTH,
      height: HANDLE_THICKNESS,
    };
    const vertical = {
      y: (height - SIDE_HANDLE_LENGTH) / 2,
      width: HANDLE_THICKNESS,
      height: SIDE_HANDLE_LENGTH,
    };
    const farInset = HANDLE_INSET + HANDLE_THICKNESS;
    handles = [
      {
        id: "top",
        type: "target",
        position: Position.Top,
        y: HANDLE_INSET,
        ...horizontal,
      },
      {
        id: "left",
        type: "source",
        position: Position.Left,
        x: HANDLE_INSET,
        ...vertical,
      },
      {
        id: "right",
        type: "source",
        position: Position.Right,
        x: NODE_WIDTH - farInset,
        ...vertical,
      },
      {
        id: "bottom",
        type: "source",
        position: Position.Bottom,
        y: height - farInset,
        ...horizontal,
      },
    ];
    handlesByHeight.set(height, handles);
  }
  return handles;
}

/**
 * Build the React Flow member nodes from the store's members, carrying over
 * what React Flow and the user own from the previous nodes: the selection and
 * the measured card size. A card that was never on screen starts out with the
 * regular card size.
 *
 * Dropping `measured` makes React Flow treat every card as uninitialized: it
 * hides the cards, stops drawing their edges and waits for its ResizeObserver
 * to measure them again. When two rebuilds land close together that
 * re-measure can be missed, leaving the edges gone until a reload.
 *
 * A node whose person did not change is reused, so its card isn't re-rendered.
 */
export function buildMemberNodes(members: Member[], prevNodes: Node[]): Node[] {
  const prevById = new Map(prevNodes.map((n) => [n.id, n]));
  return members.map((member) => {
    const prev = prevById.get(member.id);
    if (
      prev?.measured &&
      prev.data === (member as Node["data"]) &&
      prev.position.x === member.position.x &&
      prev.position.y === member.position.y
    ) {
      return prev;
    }
    return {
      id: member.id,
      type: "familyMember",
      position: member.position,
      data: member,
      selected: prev?.selected ?? false,
      measured: prev?.measured ?? { width: NODE_WIDTH, height: NODE_HEIGHT },
    };
  });
}
