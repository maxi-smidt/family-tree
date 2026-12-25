import { useCallback, useEffect, useMemo, useRef } from "react";
import { Node } from "@xyflow/react";
import { Member } from "@/types/member";
import { useTranslation } from "react-i18next";
import { TFunction } from "i18next";
import { getYear } from "@/utils/dateUtils";
import { memberCardHandles } from "@/utils/memberNodes";
import { openMember } from "@/utils/openMember";
import type { RelativeKind } from "@/utils/relatives";

const EMPTY_MEMBER_IDS = new Set<string>();

function memberAriaLabel(member: Member, t: TFunction): string {
  const name = `${member.firstName} ${member.lastName}`.trim();
  const gender = member.gender ? t(`common.gender.${member.gender}`) : "";
  const birthYear = getYear(member.date.birth)?.toString() ?? "";
  const deathYear = getYear(member.date.death)?.toString() ?? "";
  const dates = birthYear
    ? deathYear
      ? `${birthYear}–${deathYear}`
      : birthYear
    : "";
  return [name, gender, dates].filter(Boolean).join(", ");
}

interface NodeOverlay {
  hidden: boolean;
  isHighlighted: boolean;
  isConnectionSelected: boolean;
  isConnectionPath: boolean;
  isConnectionDimmed: boolean;
}

const sameOverlay = (a: NodeOverlay, b: NodeOverlay) =>
  a.hidden === b.hidden &&
  a.isHighlighted === b.isHighlighted &&
  a.isConnectionSelected === b.isConnectionSelected &&
  a.isConnectionPath === b.isConnectionPath &&
  a.isConnectionDimmed === b.isConnectionDimmed;

/**
 * The person nodes as the canvas shows them. React Flow re-renders a card
 * whenever its node object changes, so an unchanged person keeps the object
 * from the last render: dragging one card must not redraw all others.
 */
export const useFlowNodes = (
  nodes: Node[],
  onAddRelative: (kind: RelativeKind, memberId: string) => void,
  highlightedNodeId: string | null,
  isReadOnly = false,
  connectionSelectedIds: ReadonlySet<string> = EMPTY_MEMBER_IDS,
  connectionPathNodeIds: ReadonlySet<string> = EMPTY_MEMBER_IDS,
  isConnectionMode = false,
  hasConnectionPath = false,
  hiddenNodeIds: ReadonlySet<string> = EMPTY_MEMBER_IDS,
  purelyVisual = false,
  isSelectionMode = false,
) => {
  const { t } = useTranslation();

  // Callers pass a new function on every render; the cards get a stable one.
  const onAddRelativeRef = useRef(onAddRelative);
  useEffect(() => {
    onAddRelativeRef.current = onAddRelative;
  });
  const addRelative = useCallback(
    (kind: RelativeKind, memberId: string) =>
      onAddRelativeRef.current(kind, memberId),
    [],
  );

  // What a person's node was turned into, for as long as the settings shared
  // by all cards stay the same.
  const cache = useMemo(
    () => new WeakMap<Node, { overlay: NodeOverlay; view: Node }>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addRelative, isReadOnly, purelyVisual, isSelectionMode, t],
  );

  return useMemo(() => {
    return nodes.map((node) => {
      const isConnectionPath = connectionPathNodeIds.has(node.id);
      const overlay: NodeOverlay = {
        hidden: hiddenNodeIds.has(node.id),
        isHighlighted: node.id === highlightedNodeId,
        isConnectionSelected: connectionSelectedIds.has(node.id),
        isConnectionPath,
        isConnectionDimmed:
          isConnectionMode && hasConnectionPath && !isConnectionPath,
      };
      const cached = cache.get(node);
      if (cached && sameOverlay(cached.overlay, overlay)) return cached.view;

      const { hidden, ...highlight } = overlay;
      const view: Node = {
        ...node,
        ariaLabel: memberAriaLabel(node.data as Member, t),
        ariaRole: "button" as const,
        handles: memberCardHandles(node.measured?.height),
        hidden,
        data: {
          ...node.data,
          ...highlight,
          isReadOnly,
          isSelectionMode,
          onEdit: isReadOnly
            ? undefined
            : () => openMember(node.id, { mode: "edit" }),
          // Purely-visual nodes (public view) expose no person panel.
          onView: purelyVisual ? undefined : () => openMember(node.id),
          onAddRelative: isReadOnly
            ? undefined
            : (kind: RelativeKind) => addRelative(kind, node.id),
        },
      };
      cache.set(node, { overlay, view });
      return view;
    });
  }, [
    nodes,
    cache,
    addRelative,
    highlightedNodeId,
    isReadOnly,
    connectionSelectedIds,
    connectionPathNodeIds,
    isConnectionMode,
    hasConnectionPath,
    hiddenNodeIds,
    purelyVisual,
    isSelectionMode,
    t,
  ]);
};
