import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  ALL_COLUMN_IDS,
  DEFAULT_HIDDEN_COLUMNS,
  type ListColumnId,
  type ListGroupBy,
} from "@/components/view/list-view/columns";

/**
 * The full column order: unknown ids dropped, new columns added at the end,
 * and the pinned columns first, because that is where the table shows them.
 */
export function normalizeOrder(
  order: ListColumnId[],
  pinned: ListColumnId[],
): ListColumnId[] {
  const known = new Set(ALL_COLUMN_IDS);
  const kept = order.filter((id) => known.has(id));
  const all = [...kept, ...ALL_COLUMN_IDS.filter((id) => !kept.includes(id))];
  return [
    ...all.filter((id) => pinned.includes(id)),
    ...all.filter((id) => !pinned.includes(id)),
  ];
}

interface ListSettings {
  order: ListColumnId[];
  hidden: ListColumnId[];
  /** Columns that stay in place while the table scrolls sideways. */
  pinned: ListColumnId[];
  /** Column widths in pixels; empty until the user resizes a column. */
  sizing: Record<string, number>;
  groupBy: ListGroupBy | null;
  pageSize: number;
}

interface ListSettingsState extends ListSettings {
  toggleColumn: (id: ListColumnId) => void;
  togglePinned: (id: ListColumnId) => void;
  moveColumn: (id: ListColumnId, direction: "up" | "down") => void;
  setSizing: (sizing: Record<string, number>) => void;
  setGroupBy: (groupBy: ListGroupBy | null) => void;
  setPageSize: (size: number) => void;
  /** Resets the columns: which ones, their order, width and pinning. */
  reset: () => void;
}

const DEFAULT_COLUMNS = {
  order: ALL_COLUMN_IDS,
  hidden: DEFAULT_HIDDEN_COLUMNS,
  pinned: ["name"] as ListColumnId[],
  sizing: {},
};

const DEFAULT_SETTINGS: ListSettings = {
  ...DEFAULT_COLUMNS,
  groupBy: null,
  pageSize: 25,
};

const toggled = (ids: ListColumnId[], id: ListColumnId) =>
  ids.includes(id) ? ids.filter((c) => c !== id) : [...ids, id];

/** Brings settings saved by an earlier version of the list up to date. */
export function migrateListSettings(
  persisted: unknown,
  version: number,
): ListSettings {
  const prev = (persisted ?? {}) as Partial<ListSettings>;
  // v2 introduced the combined Name and Lifespan columns; earlier column
  // layouts are reset to the new defaults, keeping the page size.
  if (version < 2) {
    return { ...DEFAULT_SETTINGS, pageSize: prev.pageSize ?? 25 };
  }
  // v3 added the Generation column, which starts hidden.
  if (version < 3) {
    return {
      ...DEFAULT_SETTINGS,
      ...prev,
      hidden: [...(prev.hidden ?? DEFAULT_HIDDEN_COLUMNS), "generation"],
    };
  }
  return { ...DEFAULT_SETTINGS, ...prev };
}

export const useListSettings = create<ListSettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      toggleColumn: (id) => set((s) => ({ hidden: toggled(s.hidden, id) })),
      togglePinned: (id) => set((s) => ({ pinned: toggled(s.pinned, id) })),
      moveColumn: (id, direction) =>
        set((s) => {
          const order = normalizeOrder(s.order, s.pinned);
          const i = order.indexOf(id);
          const j = direction === "up" ? i - 1 : i + 1;
          if (i < 0 || j < 0 || j >= order.length) return s;
          // Pinned columns always come first, so nothing moves past them.
          if (s.pinned.includes(order[i]) !== s.pinned.includes(order[j]))
            return s;
          const next = [...order];
          [next[i], next[j]] = [next[j], next[i]];
          return { order: next };
        }),
      setSizing: (sizing) => set({ sizing }),
      setGroupBy: (groupBy) => set({ groupBy }),
      setPageSize: (size) => set({ pageSize: size }),
      reset: () => set(DEFAULT_COLUMNS),
    }),
    {
      name: "app-list-settings",
      version: 3,
      migrate: (persisted, version) =>
        migrateListSettings(persisted, version) as ListSettingsState,
    },
  ),
);
