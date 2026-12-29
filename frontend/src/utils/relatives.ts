import {
  PARENT_RELATION_TYPE,
  type Member,
  type Relation,
  type RelationType,
} from "@/types/member";
import { computeAncestorDepths } from "@/utils/graphUtils";
import { COUPLE_RELATION_TYPES } from "@/utils/relationKinds";
import type { MemberPlacement } from "@/utils/pendingMemberUtils";

export const RELATIVE_KINDS = [
  "parent",
  "partner",
  "child",
  "sibling",
] as const;
export type RelativeKind = (typeof RELATIVE_KINDS)[number];

/** Who is being added, seen from the person they are added to (the anchor). */
export type NewRelative =
  | { kind: "parent" | "sibling"; anchorId: string }
  | { kind: "partner"; anchorId: string; relationType: RelationType }
  | { kind: "child"; anchorId: string; otherParentId: string | null };

const MAX_PARENTS = 2;

export function parentIdsOf(member: Pick<Member, "parents">): string[] {
  return [member.parents.paternalParent, member.parents.maternalParent].filter(
    (id): id is string => Boolean(id),
  );
}

/** Why this kind of relative can't be added to `member`, if it can't. */
export function relativeBlocker(
  kind: RelativeKind,
  member: Pick<Member, "parents">,
): "parents-complete" | "parents-missing" | null {
  const parents = parentIdsOf(member).length;
  if (kind === "parent" && parents >= MAX_PARENTS) return "parents-complete";
  // Siblings are people with the same parents, not a relation of their own.
  if (kind === "sibling" && parents === 0) return "parents-missing";
  return null;
}

/** People the anchor may have a child with: partners and co-parents. */
export function possibleOtherParents(
  anchorId: string,
  members: Member[],
): Member[] {
  const ids = new Set<string>();
  for (const member of members) {
    for (const { toMemberId, relationType } of member.relations ?? []) {
      if (!COUPLE_RELATION_TYPES.has(relationType)) continue;
      if (member.id === anchorId) ids.add(toMemberId);
      else if (toMemberId === anchorId) ids.add(member.id);
    }
    const parents = parentIdsOf(member);
    if (parents.includes(anchorId)) parents.forEach((id) => ids.add(id));
  }
  ids.delete(anchorId);
  return members.filter((member) => ids.has(member.id));
}

export function startRelative(
  kind: RelativeKind,
  anchorId: string,
  members: Member[],
): NewRelative {
  switch (kind) {
    case "partner":
      return { kind, anchorId, relationType: "partner" };
    case "child": {
      const others = possibleOtherParents(anchorId, members);
      // With several partners there is no telling which one it is.
      return {
        kind,
        anchorId,
        otherParentId: others.length === 1 ? others[0].id : null,
      };
    }
    default:
      return { kind, anchorId };
  }
}

/** The family name the new person most likely has, or "" for no guess. */
export function suggestedLastName(
  relative: NewRelative,
  members: Member[],
): string {
  const anchor = members.find((m) => m.id === relative.anchorId);
  if (!anchor || relative.kind === "partner") return "";
  if (relative.kind === "child") {
    const other = members.find((m) => m.id === relative.otherParentId);
    return (other?.gender === "m" && anchor.gender !== "m" ? other : anchor)
      .lastName;
  }
  return anchor.maidenName || anchor.lastName;
}

/** The row this child's other parent, or this parent's children, stand on. */
function existingRow(
  relative: NewRelative,
  anchor: Member,
  members: Member[],
): number | undefined {
  if (relative.kind === "parent") {
    const parentIds = parentIdsOf(anchor);
    return members.find(
      (m) => parentIds.includes(m.id) && m.position.y < anchor.position.y,
    )?.position.y;
  }
  return members.find(
    (m) =>
      parentIdsOf(m).includes(anchor.id) && m.position.y > anchor.position.y,
  )?.position.y;
}

/**
 * Where the new person goes, before looking for a free spot nearby. `rowY` is
 * set when others of that generation already stand on a row of their own.
 */
export function relativePlacement(
  relative: NewRelative,
  members: Member[],
): {
  anchor: { x: number; y: number };
  placement: MemberPlacement;
  rowY?: number;
} | null {
  const anchorMember = members.find((m) => m.id === relative.anchorId);
  if (!anchorMember) return null;
  const anchor = anchorMember.position;
  switch (relative.kind) {
    case "parent":
      return {
        anchor,
        placement: "parent",
        rowY: existingRow(relative, anchorMember, members),
      };
    case "child": {
      const other = members.find(
        (m) => m.id === relative.otherParentId,
      )?.position;
      return {
        anchor: other
          ? { x: (anchor.x + other.x) / 2, y: (anchor.y + other.y) / 2 }
          : anchor,
        placement: "child",
        rowY: existingRow(relative, anchorMember, members),
      };
    }
    default:
      return { anchor, placement: "right" };
  }
}

/**
 * The relations that make `personId` this relative. Someone who is already in
 * the tree keeps the parents they have.
 */
export function relativeLinks(
  relative: NewRelative,
  personId: string,
  members: Member[],
): Relation[] {
  const { anchorId } = relative;
  const parentLink = (childId: string, parentId: string): Relation => ({
    fromMemberId: childId,
    toMemberId: parentId,
    relationType: PARENT_RELATION_TYPE,
  });
  const known = members.find((m) => m.id === personId);
  const knownParents = known ? parentIdsOf(known) : [];

  switch (relative.kind) {
    case "parent":
      return [parentLink(anchorId, personId)];
    case "partner":
      return [
        {
          fromMemberId: anchorId,
          toMemberId: personId,
          relationType: relative.relationType,
        },
      ];
    case "child": {
      const parents = [anchorId];
      if (relative.otherParentId && knownParents.length === 0)
        parents.push(relative.otherParentId);
      return parents.map((id) => parentLink(personId, id));
    }
    case "sibling": {
      const anchor = members.find((m) => m.id === anchorId);
      return (anchor ? parentIdsOf(anchor) : [])
        .filter((id) => !knownParents.includes(id))
        .map((id) => parentLink(personId, id));
    }
  }
}

/**
 * The people already in the tree who can become this relative: nobody ends up
 * as their own ancestor, with more than two parents or linked twice.
 */
export function eligibleRelatives(
  relative: NewRelative,
  members: Member[],
): Member[] {
  const anchor = members.find((m) => m.id === relative.anchorId);
  if (!anchor) return [];
  const anchorParents = parentIdsOf(anchor);
  const ancestors = computeAncestorDepths(members, anchor.id);

  switch (relative.kind) {
    case "parent": {
      const descendants = descendantIds(anchor.id, members);
      return members.filter(
        (m) => !descendants.has(m.id) && !anchorParents.includes(m.id),
      );
    }
    case "child": {
      const otherAncestors = relative.otherParentId
        ? computeAncestorDepths(members, relative.otherParentId)
        : new Map<string, number>();
      return members.filter((m) => {
        const parents = parentIdsOf(m);
        return (
          !ancestors.has(m.id) &&
          // Only linked to the other parent when they have none yet.
          !(parents.length === 0 && otherAncestors.has(m.id)) &&
          !parents.includes(anchor.id) &&
          parents.length < MAX_PARENTS
        );
      });
    }
    case "partner":
      return members.filter(
        (m) =>
          m.id !== anchor.id &&
          !anchorParents.includes(m.id) &&
          !parentIdsOf(m).includes(anchor.id) &&
          !areRelated(anchor, m),
      );
    case "sibling": {
      const parentAncestors = new Set(
        anchorParents.flatMap((id) => [
          ...computeAncestorDepths(members, id).keys(),
        ]),
      );
      return members.filter((m) => {
        if (m.id === anchor.id || parentAncestors.has(m.id)) return false;
        const parents = parentIdsOf(m);
        const together = new Set([...parents, ...anchorParents]);
        return together.size <= MAX_PARENTS && together.size > parents.length;
      });
    }
  }
}

/** `id` and everyone descending from them. */
function descendantIds(id: string, members: Member[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const member of members) {
    for (const parentId of parentIdsOf(member)) {
      children.set(parentId, [...(children.get(parentId) ?? []), member.id]);
    }
  }
  const found = new Set([id]);
  for (const current of found) {
    children.get(current)?.forEach((childId) => found.add(childId));
  }
  return found;
}

/** Whether a relation other than parent and child links the two already. */
function areRelated(a: Member, b: Member): boolean {
  const linksTo = (from: Member, to: Member) =>
    (from.relations ?? []).some((r) => r.toMemberId === to.id);
  return linksTo(a, b) || linksTo(b, a);
}
