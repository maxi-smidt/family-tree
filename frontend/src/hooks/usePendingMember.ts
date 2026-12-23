import { useState } from "react";
import { createMember, Member } from "@/types/member";
import {
  freeMemberPosition,
  nextMemberPosition,
} from "@/utils/pendingMemberUtils";
import {
  NewRelative,
  parentIdsOf,
  relativeLinks,
  relativePlacement,
  RelativeKind,
  startRelative,
  suggestedLastName,
} from "@/utils/relatives";
import { getMemberFullName } from "@/utils/memberUtils";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { type HistoryEntry, useMemberStore } from "@/hooks/useMemberStore";
import { useRetainedMember } from "@/hooks/useRetainedMember";
import { useSectionStore } from "@/hooks/useSectionStore";
import { SectionSuggestionDB } from "@/types/section";
import i18n from "@/i18n/i18n";
import { toast } from "sonner";

interface MemberSectionSuggestions {
  memberId: string;
  memberName: string;
  suggestions: SectionSuggestionDB[];
}

/** Someone just created who hasn't been given their place on the canvas yet. */
interface NewMemberPlacement {
  memberId: string;
  memberName: string;
  /** The undo step that created them. */
  creation?: HistoryEntry;
  /** Opens the form for the next person, after "Save and add another". */
  openNext?: () => void;
}

interface UsePendingMemberOptions {
  /** Whether new people are placed by the user instead of automatically. */
  canPlace?: boolean;
}

/** The people on the canvas right now, also right after a save. */
const currentMembers = () => useMemberStore.getState().members;

export const usePendingMember = ({
  canPlace = false,
}: UsePendingMemberOptions = {}) => {
  const addMember = useMemberStore((s) => s.addMember);
  const addRelations = useMemberStore((s) => s.addRelations);
  const placeNewMember = useMemberStore((s) => s.placeNewMember);
  const getSectionSuggestions = useSectionStore((s) => s.getSectionSuggestions);
  const addMemberToSections = useSectionStore((s) => s.addMemberToSections);

  const [pendingNewMember, setPendingNewMember] = useState<Member | null>(null);
  // One entry per person: several can be added before the first is answered.
  const [suggestionQueue, setSuggestionQueue] = useState<
    MemberSectionSuggestions[]
  >([]);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [newRelative, setNewRelative] = useState<NewRelative | null>(null);
  const [placement, setPlacement] = useState<NewMemberPlacement | null>(null);

  const isNewMemberSession =
    pendingNewMember !== null && pendingNewMember.id === editingMemberId;
  const existingMember = useRetainedMember(editingMemberId);
  const editingMember = isNewMemberSession ? pendingNewMember : existingMember;
  const sectionSuggestions = placement ? null : (suggestionQueue[0] ?? null);

  const openNew = (member: Member, relative: NewRelative | null) => {
    setPendingNewMember(member);
    setNewRelative(relative);
    setEditingMemberId(member.id);
    setIsEditMode(true);
  };

  /** Open the form for a new relative of `anchorId`. */
  const addRelative = (kind: RelativeKind, anchorId: string) => {
    const members = currentMembers();
    if (!members.some((m) => m.id === anchorId)) return;
    openRelative(startRelative(kind, anchorId, members));
  };

  // Their place is settled on saving, once the other parent is known.
  const openRelative = (relative: NewRelative) =>
    openNew(
      {
        ...createMember({ x: 0, y: 0 }),
        lastName: suggestedLastName(relative, currentMembers()),
      },
      relative,
    );

  /** Open the sheet for an existing member in edit mode. */
  const editExisting = (member: Member) => {
    setPendingNewMember(null);
    setNewRelative(null);
    setEditingMemberId(member.id);
    setIsEditMode(true);
  };

  /** Create a brand-new member from an externally-built Member object (e.g. MemberControls). */
  const createNew = (member: Member) =>
    openNew(
      {
        ...member,
        position: freeMemberPosition(
          member.position,
          currentMembers().map((m) => m.position),
        ),
      },
      null,
    );

  /** Create the very first member, positioned at the given flow coordinates. */
  const addFirstMember = (position: { x: number; y: number }) =>
    openNew(createMember(position), null);

  /** Discard the pending new member without saving. */
  const discardNewMember = () => {
    setPendingNewMember(null);
    setNewRelative(null);
  };

  /** Called when the sheet closes. */
  const closeSheet = () => {
    setEditingMemberId(null);
    discardNewMember();
  };

  /** Suggested sections for a member who just gained a relative — surfaced as
   *  a short-lived prompt, never joined silently (#990). Skipped while working
   *  in a section: the backend already put the new member into that section. */
  const checkSectionSuggestions = async (
    memberId: string,
    memberName: string,
  ) => {
    if (useMemberStore.getState().focusSectionIds?.length) return;
    try {
      const suggestions = await getSectionSuggestions(memberId);
      if (suggestions.length === 0) return;
      setSuggestionQueue((queue) => [
        ...queue,
        { memberId, memberName, suggestions },
      ]);
    } catch {
      // Suggestions are a convenience, not required for the save itself.
    }
  };

  /** A relation nobody can see on the canvas would look like a failed save. */
  const showRelationType = (relative: NewRelative) => {
    if (relative.kind !== "partner") return;
    const { visibleRelationTypes, toggleRelationType } =
      useFamilyTreeSettings.getState();
    if (!visibleRelationTypes.includes(relative.relationType))
      toggleRelationType(relative.relationType);
  };

  /** Save the pending new member together with their relations. */
  const saveNewMember = async (
    data: Partial<Member>,
    { addAnother = false }: { addAnother?: boolean } = {},
  ) => {
    if (!pendingNewMember) return;
    const members = currentMembers();
    const person = { ...pendingNewMember, ...data };
    const place = newRelative && relativePlacement(newRelative, members);
    if (place) {
      person.position = freeMemberPosition(
        nextMemberPosition(place.anchor, place.placement),
        members.map((m) => m.position),
        place.placement,
      );
    }
    await addMember(
      person,
      newRelative ? relativeLinks(newRelative, person.id, members) : [],
    );

    if (newRelative) {
      showRelationType(newRelative);
      void checkSectionSuggestions(person.id, getMemberFullName(person));
    }

    const openNext = addAnother
      ? () =>
          newRelative
            ? openRelative(newRelative)
            : createNew(createMember(person.position))
      : undefined;
    // They already have a suggested spot, so nothing is lost if the user
    // leaves without choosing one. The very first person has nobody to be
    // placed next to.
    const { undoStack } = useMemberStore.getState();
    if (
      canPlace &&
      members.length > 0 &&
      currentMembers().some((m) => m.id === person.id)
    ) {
      closeSheet();
      setPlacement({
        memberId: person.id,
        memberName: getMemberFullName(person),
        creation: undoStack[undoStack.length - 1],
        openNext,
      });
    } else if (openNext) {
      openNext();
    } else {
      closeSheet();
    }
  };

  /** Put the new person at `position`, or leave them at the suggested spot. */
  const finishPlacement = (position?: { x: number; y: number }) => {
    if (!placement) return;
    const { memberId, creation, openNext } = placement;
    if (position) {
      // The store reports a failed save and puts the card back.
      placeNewMember({ id: memberId, ...position }, creation).catch(() => {});
    }
    setPlacement(null);
    openNext?.();
  };

  /** The person is gone, for example after an undo or a workspace switch. */
  const dropPlacement = () => setPlacement(null);

  /** Make someone who is already in the tree the relative being added. */
  const connectExisting = async (personId: string) => {
    if (!newRelative) return;
    await addRelations(relativeLinks(newRelative, personId, currentMembers()));
    showRelationType(newRelative);
    closeSheet();
  };

  /** Whether another relative of the same kind can follow this one. */
  const canAddAnother =
    newRelative?.kind !== "parent" ||
    currentMembers().some(
      (m) => m.id === newRelative.anchorId && parentIdsOf(m).length === 0,
    );

  const dismissSectionSuggestions = () =>
    setSuggestionQueue((queue) => queue.slice(1));

  /** Add the new member to one suggested section, as answered in the
   *  prompt. Rethrows so the prompt can leave that row unanswered. */
  const addToSuggestedSection = async (sectionId: string) => {
    if (!sectionSuggestions) return;
    try {
      await addMemberToSections(sectionSuggestions.memberId, [sectionId]);
    } catch (error) {
      toast.error(i18n.t("workspace-nav.new-member-suggestions.error"));
      throw error;
    }
  };

  return {
    // State
    pendingNewMember,
    editingMemberId,
    isEditMode,
    isNewMemberSession,
    newRelative,
    canAddAnother,
    placement,
    editingMember,
    sectionSuggestions,
    // Setters (for useFlowNodes compatibility)
    setEditingMemberId,
    setIsEditMode,
    setNewRelative,
    // Handlers
    addRelative,
    editExisting,
    createNew,
    addFirstMember,
    closeSheet,
    discardNewMember,
    saveNewMember,
    connectExisting,
    finishPlacement,
    dropPlacement,
    addToSuggestedSection,
    dismissSectionSuggestions,
  };
};
