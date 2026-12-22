import { create } from "zustand";

interface Guard {
  requestSave: () => Promise<boolean>;
}

interface UnsavedChangesState {
  guards: Record<string, Guard>;
  pendingNav: (() => void) | null;
  dialogOpen: boolean;
  /** The one guard the open question is about; null asks for all of them. */
  closingId: string | null;

  register: (id: string, guard: Guard) => void;
  unregister: (id: string) => void;
  hasUnsaved: () => boolean;
  guardNavigate: (action: () => void) => void;
  /** Run `action`, which closes the dialog guarded by `id`, but ask first if
   *  that dialog has unsaved changes. Other guards are left alone. */
  guardClose: (id: string, action: () => void) => void;
  resolveStay: () => void;
  resolveDiscard: () => void;
  resolveSave: () => Promise<void>;
}

const ANSWERED = { pendingNav: null, dialogOpen: false, closingId: null };

/** All guards dropped, or only the one the question was about. */
const withoutGuards = (guards: Record<string, Guard>, id: string | null) =>
  id === null
    ? {}
    : Object.fromEntries(Object.entries(guards).filter(([key]) => key !== id));

export const useUnsavedChangesStore = create<UnsavedChangesState>(
  (set, get) => ({
    guards: {},
    pendingNav: null,
    dialogOpen: false,
    closingId: null,

    register: (id, guard) =>
      set((s) => ({ guards: { ...s.guards, [id]: guard } })),

    unregister: (id) =>
      set((s) => {
        const next = { ...s.guards };
        delete next[id];
        // The dialog was saved or went away meanwhile: nothing left to ask.
        return s.closingId === id
          ? { guards: next, ...ANSWERED }
          : { guards: next };
      }),

    hasUnsaved: () => Object.keys(get().guards).length > 0,

    guardNavigate: (action) => {
      if (!get().hasUnsaved()) {
        action();
        return;
      }
      set({ pendingNav: action, dialogOpen: true, closingId: null });
    },

    guardClose: (id, action) => {
      if (!get().guards[id]) {
        action();
        return;
      }
      set({ pendingNav: action, dialogOpen: true, closingId: id });
    },

    resolveStay: () => set(ANSWERED),

    resolveDiscard: () => {
      const { pendingNav, closingId, guards } = get();
      set({ guards: withoutGuards(guards, closingId), ...ANSWERED });
      pendingNav?.();
    },

    resolveSave: async () => {
      // Read before saving: the question itself closes right after the click.
      const { pendingNav, closingId, guards } = get();
      const saving =
        closingId === null ? Object.values(guards) : [guards[closingId]];
      const results = await Promise.all(saving.map((g) => g?.requestSave()));
      if (results.every((saved) => saved !== false)) {
        set((s) => ({
          guards: withoutGuards(s.guards, closingId),
          ...ANSWERED,
        }));
        pendingNav?.();
      }
    },
  }),
);
