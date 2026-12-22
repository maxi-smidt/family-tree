import { Member, MemberUpdate } from "@/types/member";

/** The person fields the edit form writes, in the shape the API takes. */
export type MemberEdit = Omit<
  MemberUpdate,
  "isCollapsed" | "positionX" | "positionY"
>;
export type MemberEditKey = keyof MemberEdit;

// The API trims these and stores blanks as "no value", so neither counts as a
// difference. Typing a space must not make the form replace what was typed.
const text = (value: string | null | undefined) => (value ?? "").trim() || null;

export function memberToEdit(member: Member): Required<MemberEdit> {
  return {
    academicTitle: text(member.academicTitle),
    firstName: (member.firstName ?? "").trim(),
    middleNames: text(member.middleNames),
    baptismalName: text(member.baptismalName),
    lastName: (member.lastName ?? "").trim(),
    maidenName: text(member.maidenName),
    gender: member.gender,
    imageData: member.imageData || null,
    dateOfBirth: member.date.birth || null,
    dateOfDeath: member.date.death || null,
    deceased: member.deceased,
    adopted: member.adopted,
    additionalData: text(member.additionalData),
    birthplace: text(member.birthplace),
    hometown: text(member.hometown),
    cemetery: text(member.cemetery),
    placesLived:
      member.placesLived.length > 0 ? JSON.stringify(member.placesLived) : null,
    paternalParentId: member.parents.paternalParent,
    maternalParentId: member.parents.maternalParent,
  };
}

/** Only the fields of `member` that differ from `baseline`. */
export function diffMember(member: Member, baseline: Member): MemberEdit {
  const next = memberToEdit(member);
  const previous = memberToEdit(baseline);
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) => value !== previous[key as MemberEditKey],
    ),
  );
}

/** `target` with the given fields taken from `source`. */
export function copyMemberFields(
  target: Member,
  source: Member,
  keys: MemberEditKey[],
): Member {
  const next: Member = {
    ...target,
    date: { ...target.date },
    parents: { ...target.parents },
  };
  for (const key of keys) {
    switch (key) {
      case "dateOfBirth":
        next.date.birth = source.date.birth;
        break;
      case "dateOfDeath":
        next.date.death = source.date.death;
        break;
      case "paternalParentId":
        next.parents.paternalParent = source.parents.paternalParent;
        break;
      case "maternalParentId":
        next.parents.maternalParent = source.parents.maternalParent;
        break;
      default:
        Object.assign(next, { [key]: source[key] });
    }
  }
  return next;
}

export interface MemberDraft {
  /** What the form shows. */
  data: Member;
  /** The last values known to be persisted; only differences are saved. */
  baseline: Member;
}

/**
 * Take over what changed on the server from `previous` to `current` (someone
 * else's edit, an undo, details that finished loading). Fields being edited
 * keep the text typed so far; only their baseline moves.
 */
export function rebaseDraft(
  draft: MemberDraft,
  previous: Member,
  current: Member,
): { draft: MemberDraft; adopted: MemberEditKey[] } {
  const changed = Object.keys(diffMember(current, previous)) as MemberEditKey[];
  if (changed.length === 0) return { draft, adopted: [] };
  const edited = diffMember(draft.data, draft.baseline);
  const differs = diffMember(draft.data, current);
  const adopted = changed.filter((key) => !(key in edited) && key in differs);
  return {
    draft: {
      data: adopted.length
        ? copyMemberFields(draft.data, current, adopted)
        : draft.data,
      baseline: copyMemberFields(draft.baseline, current, changed),
    },
    adopted,
  };
}

/**
 * Settle a finished save: the sent values become the baseline, unless the
 * server's version of a field already moved on while the save was running. The
 * stored portrait URL replaces the uploaded image, so it isn't uploaded again.
 */
export function settleDraft(
  draft: MemberDraft,
  sent: MemberDraft,
  keys: MemberEditKey[],
  storedImage: string | null | undefined,
): MemberDraft {
  const moved = diffMember(draft.baseline, sent.baseline);
  const portraitSent = keys.includes("imageData");
  const saved: Member =
    portraitSent && storedImage
      ? { ...sent.data, imageData: storedImage }
      : sent.data;
  const settled = keys.filter((key) => !(key in moved));
  const portraitUnchanged =
    portraitSent && draft.data.imageData === sent.data.imageData;
  return {
    data: portraitUnchanged
      ? { ...draft.data, imageData: saved.imageData }
      : draft.data,
    baseline: copyMemberFields(draft.baseline, saved, settled),
  };
}
