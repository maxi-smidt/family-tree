import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingMember } from "./usePendingMember";
import { useMemberStore } from "./useMemberStore";
import { useSectionStore } from "./useSectionStore";
import { useFamilyTreeSettings } from "./useFamilyTreeSettings";
import { createMember, Member } from "@/types/member";
import { SectionSuggestionDB } from "@/types/section";

const PARENT: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "parent-1",
  firstName: "Otto",
  lastName: "Adams",
};

const SUGGESTION: SectionSuggestionDB = {
  section: {
    id: "s1",
    workspace_id: "tree-1",
    name: "Vienna branch",
    position: 0,
    created_at: "2024-01-01T00:00:00Z",
    member_count: 4,
    can_write: true,
  },
  matched_via_member_ids: ["parent-1"],
};

describe("usePendingMember — new-member section suggestions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useMemberStore.setState({
      members: [PARENT],
      focusSectionIds: null,
      addMember: vi.fn().mockResolvedValue(undefined),
      addRelations: vi.fn().mockResolvedValue(undefined),
    });
    useSectionStore.setState({
      getSectionSuggestions: vi.fn().mockResolvedValue([]),
      addMemberToSections: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("surfaces suggestions after a relation-creating save", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(useSectionStore.getState().getSectionSuggestions).toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toEqual({
      memberId: expect.any(String),
      memberName: "Lea Adams",
      suggestions: [SUGGESTION],
    });
  });

  it("does not check suggestions when the save has no relation", async () => {
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.createNew(createMember({ x: 0, y: 0 })));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(
      useSectionStore.getState().getSectionSuggestions,
    ).not.toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toBeNull();
  });

  it("adding to a suggested section adds the member to it", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });
    const memberId = result.current.sectionSuggestions?.memberId as string;

    await act(async () => {
      await result.current.addToSuggestedSection("s1");
    });

    expect(useSectionStore.getState().addMemberToSections).toHaveBeenCalledWith(
      memberId,
      ["s1"],
    );
  });

  it("does not suggest sections while working in a section", async () => {
    useMemberStore.setState({ focusSectionIds: ["s1"] });
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(
      useSectionStore.getState().getSectionSuggestions,
    ).not.toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toBeNull();
  });

  it("asks about each person when several are added in a row", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    for (const firstName of ["Lea", "Max"]) {
      await act(async () => {
        await result.current.saveNewMember({ firstName }, { addAnother: true });
      });
    }

    expect(result.current.sectionSuggestions?.memberName).toBe("Lea Adams");
    act(() => result.current.dismissSectionSuggestions());
    expect(result.current.sectionSuggestions?.memberName).toBe("Max Adams");
  });

  it("skipping clears the suggestion without adding anything", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    act(() => result.current.dismissSectionSuggestions());

    expect(result.current.sectionSuggestions).toBeNull();
    expect(
      useSectionStore.getState().addMemberToSections,
    ).not.toHaveBeenCalled();
  });
});

describe("usePendingMember — new relatives", () => {
  const addMember = vi.fn();
  const addRelations = vi.fn();

  beforeEach(() => {
    addMember.mockReset().mockResolvedValue(undefined);
    addRelations.mockReset().mockResolvedValue(undefined);
    useMemberStore.setState({ members: [PARENT], addMember, addRelations });
    useSectionStore.setState({
      getSectionSuggestions: vi.fn().mockResolvedValue([]),
    });
    useFamilyTreeSettings.setState({ visibleRelationTypes: ["parent"] });
  });

  it("puts a second parent beside the first, not on top of them", async () => {
    const first: Member = {
      ...createMember({ x: 0, y: -200 }),
      id: "first-parent",
    };
    useMemberStore.setState({
      members: [
        {
          ...PARENT,
          parents: { paternalParent: first.id, maternalParent: null },
        },
        first,
      ],
    });
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("parent", "parent-1"));
    await act(() => result.current.saveNewMember({ firstName: "Eva" }));

    expect(addMember.mock.calls[0][0].position).toEqual({ x: 300, y: -200 });
  });

  it("puts another child on the row its siblings stand on", async () => {
    const sibling: Member = {
      ...createMember({ x: 0, y: 325 }),
      id: "sibling",
      parents: { paternalParent: PARENT.id, maternalParent: null },
    };
    useMemberStore.setState({ members: [PARENT, sibling] });
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(() => result.current.saveNewMember({ firstName: "Eva" }));

    expect(addMember.mock.calls[0][0].position).toEqual({ x: 300, y: 325 });
  });

  it("moves a person added from the toolbar off an occupied spot", () => {
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.createNew(createMember({ x: 0, y: 0 })));

    expect(result.current.newMember?.position).toEqual({ x: 300, y: 0 });
  });

  it("saves a partner and the relationship in one step, and shows it", async () => {
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("partner", "parent-1"));
    act(() =>
      result.current.setNewRelative({
        kind: "partner",
        anchorId: "parent-1",
        relationType: "married",
      }),
    );
    await act(() => result.current.saveNewMember({ firstName: "Eva" }));

    const [person, links] = addMember.mock.calls[0];
    expect(addMember).toHaveBeenCalledTimes(1);
    expect(links).toEqual([
      {
        fromMemberId: "parent-1",
        toMemberId: person.id,
        relationType: "married",
      },
    ]);
    expect(useFamilyTreeSettings.getState().visibleRelationTypes).toContain(
      "married",
    );
    expect(result.current.newMember).toBeNull();
  });

  it("starts the next child of the same parent with an empty form", async () => {
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    const firstId = result.current.newMember?.id;
    await act(() =>
      result.current.saveNewMember(
        { firstName: "Lea", gender: "f" },
        { addAnother: true },
      ),
    );

    expect(result.current.newRelative).toMatchObject({
      kind: "child",
      anchorId: "parent-1",
    });
    expect(result.current.newMember).toMatchObject({
      firstName: "",
      lastName: "Adams",
      gender: null,
    });
    expect(result.current.newMember?.id).not.toBe(firstId);
  });

  describe("placed by the user", () => {
    const placeNewMember = vi.fn();

    beforeEach(() => {
      placeNewMember.mockReset().mockResolvedValue(undefined);
      addMember.mockImplementation((person: Member) => {
        useMemberStore.setState((s) => ({ members: [...s.members, person] }));
        return Promise.resolve();
      });
      useMemberStore.setState({ placeNewMember });
    });

    const saveChild = async (addAnother = false) => {
      const hook = renderHook(() => usePendingMember({ canPlace: true }));
      act(() => hook.result.current.addRelative("child", "parent-1"));
      await act(() =>
        hook.result.current.saveNewMember({ firstName: "Lea" }, { addAnother }),
      );
      return hook.result;
    };

    it("closes the form and waits for a spot", async () => {
      const result = await saveChild();

      expect(result.current.newMember).toBeNull();
      expect(result.current.placement?.memberName).toBe("Lea Adams");
      const memberId = result.current.placement?.memberId;

      act(() => result.current.finishPlacement({ x: 40, y: 80 }));

      expect(placeNewMember.mock.calls[0][0]).toEqual({
        id: memberId,
        x: 40,
        y: 80,
      });
      expect(result.current.placement).toBeNull();
    });

    it("leaves the person at the suggested spot without a choice", async () => {
      const result = await saveChild();

      act(() => result.current.finishPlacement());

      expect(placeNewMember).not.toHaveBeenCalled();
      expect(result.current.placement).toBeNull();
    });

    it("opens the next form once the person has their place", async () => {
      const result = await saveChild(true);
      expect(result.current.newMember).toBeNull();

      act(() => result.current.finishPlacement({ x: 40, y: 80 }));

      expect(result.current.newRelative?.kind).toBe("child");
      expect(result.current.newMember).not.toBeNull();
    });

    it("doesn't ask where to put the first person of a tree", async () => {
      useMemberStore.setState({ members: [] });
      const { result } = renderHook(() => usePendingMember({ canPlace: true }));

      act(() => result.current.addFirstMember({ x: 0, y: 0 }));
      await act(() => result.current.saveNewMember({ firstName: "Lea" }));

      expect(result.current.placement).toBeNull();
      expect(result.current.newMember).toBeNull();
    });
  });

  it("keeps the form when saving fails", async () => {
    addMember.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(async () => {
      await expect(result.current.saveNewMember({})).rejects.toThrow("offline");
    });

    expect(result.current.newMember).not.toBeNull();
  });

  it("connects someone already in the tree without creating a person", async () => {
    const known: Member = { ...createMember({ x: 600, y: 0 }), id: "known" };
    useMemberStore.setState({ members: [PARENT, known] });
    const { result } = renderHook(() => usePendingMember());

    act(() => result.current.addRelative("child", "parent-1"));
    await act(() => result.current.connectExisting("known"));

    expect(addMember).not.toHaveBeenCalled();
    expect(addRelations).toHaveBeenCalledWith([
      {
        fromMemberId: "known",
        toMemberId: "parent-1",
        relationType: "parent",
      },
    ]);
    expect(result.current.newMember).toBeNull();
  });
});
