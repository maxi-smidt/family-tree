import { create } from "zustand";
import {
  SectionCreateInput,
  SectionDB,
  SectionDependentsDB,
  SectionDirection,
  SectionPreviewDB,
  SectionSuggestionDB,
  SectionUpdateInput,
} from "@/types/section";
import { MemberDB } from "@/types/member";
import { WorkspaceService } from "@/services/WorkspaceService";
import { activeTreeId, isActiveTree } from "@/hooks/useWorkspaceStore";

interface SectionState {
  sections: SectionDB[];
  initialized: boolean;
  loading: boolean;
  refreshSections: (workspaceId?: string) => Promise<void>;
  previewSection: (
    rootMemberId: string,
    direction: SectionDirection,
  ) => Promise<SectionPreviewDB>;
  createSection: (payload: SectionCreateInput) => Promise<SectionDB>;
  updateSection: (
    sectionId: string,
    payload: SectionUpdateInput,
  ) => Promise<void>;
  getSectionDependents: (sectionId: string) => Promise<SectionDependentsDB>;
  deleteSection: (sectionId: string, reassignScopeTo?: string) => Promise<void>;
  getSectionMembers: (sectionId: string) => Promise<MemberDB[]>;
  setSectionMembers: (sectionId: string, memberIds: string[]) => Promise<void>;
  getSectionSuggestions: (memberId: string) => Promise<SectionSuggestionDB[]>;
  /** Adds a newly-created member to each of the given sections without
   *  disturbing anyone else already in them — the confirmation step for a
   *  new-member section suggestion (#990). ``PUT .../members`` is a full
   *  replace, so this reads each section's current membership first. */
  addMemberToSections: (
    memberId: string,
    sectionIds: string[],
  ) => Promise<void>;
  /** Adds people to one section, keeping everyone already in it. Resolves
   *  with how many of them were new to it. */
  addMembersToSection: (
    memberIds: string[],
    sectionId: string,
  ) => Promise<number>;
  clear: () => void;
}

export const useSectionStore = create<SectionState>((set, get) => {
  // Guards against a slower, superseded refresh overwriting a newer one —
  // same pattern as useActivityStore.
  let requestId = 0;

  return {
    sections: [],
    initialized: false,
    loading: false,

    refreshSections: async (workspaceId = activeTreeId()) => {
      if (!workspaceId) {
        set({ sections: [], initialized: false });
        return;
      }
      const reqId = ++requestId;
      set({ loading: true });
      try {
        const sections = await WorkspaceService.getSections(workspaceId);
        if (reqId !== requestId || !isActiveTree(workspaceId)) return;
        set({ sections, initialized: true, loading: false });
      } catch {
        if (reqId !== requestId || !isActiveTree(workspaceId)) return;
        set({ loading: false });
      }
    },

    previewSection: (rootMemberId, direction) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      return WorkspaceService.previewSection(
        workspaceId,
        rootMemberId,
        direction,
      );
    },

    createSection: async (payload) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      const section = await WorkspaceService.createSection(
        workspaceId,
        payload,
      );
      await get().refreshSections(workspaceId);
      return section;
    },

    updateSection: async (sectionId, payload) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) return;
      await WorkspaceService.updateSection(workspaceId, sectionId, payload);
      await get().refreshSections(workspaceId);
    },

    getSectionDependents: (sectionId) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      return WorkspaceService.getSectionDependents(workspaceId, sectionId);
    },

    deleteSection: async (sectionId, reassignScopeTo) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) return;
      await WorkspaceService.deleteSection(
        workspaceId,
        sectionId,
        reassignScopeTo,
      );
      await get().refreshSections(workspaceId);
    },

    getSectionMembers: (sectionId) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      return WorkspaceService.getSectionMembers(workspaceId, sectionId);
    },

    setSectionMembers: async (sectionId, memberIds) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) return;
      await WorkspaceService.setSectionMembers(
        workspaceId,
        sectionId,
        memberIds,
      );
      await get().refreshSections(workspaceId);
    },

    getSectionSuggestions: (memberId) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      return WorkspaceService.getSectionSuggestions(workspaceId, memberId);
    },

    addMemberToSections: async (memberId, sectionIds) => {
      const workspaceId = activeTreeId();
      if (!workspaceId || !sectionIds.length) return;
      await Promise.all(
        sectionIds.map(async (sectionId) => {
          const current = await WorkspaceService.getSectionMembers(
            workspaceId,
            sectionId,
          );
          const memberIds = new Set(current.map((m) => m.id));
          memberIds.add(memberId);
          await WorkspaceService.setSectionMembers(workspaceId, sectionId, [
            ...memberIds,
          ]);
        }),
      );
      await get().refreshSections(workspaceId);
    },

    addMembersToSection: async (memberIds, sectionId) => {
      const workspaceId = activeTreeId();
      if (!workspaceId) throw new Error("No active workspace");
      const current = await WorkspaceService.getSectionMembers(
        workspaceId,
        sectionId,
      );
      const all = new Set(current.map((m) => m.id));
      const before = all.size;
      for (const id of memberIds) all.add(id);
      const added = all.size - before;
      if (added > 0) {
        await WorkspaceService.setSectionMembers(workspaceId, sectionId, [
          ...all,
        ]);
        await get().refreshSections(workspaceId);
      }
      return added;
    },

    clear: () => {
      requestId++;
      set({ sections: [], initialized: false, loading: false });
    },
  };
});
