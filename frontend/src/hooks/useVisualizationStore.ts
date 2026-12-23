import { create } from "zustand";
import {
  isVisualizationChart,
  type VisualizationChart,
} from "@/lib/visualizations";
import { parseLocation } from "@/utils/appLocation";

const CHART_STORAGE_KEY = "ft_visualization_chart";

function readInitial(): Pick<VisualizationState, "chart" | "focusId"> {
  // Like the active view, the URL wins over what this browser showed last.
  const fromUrl = parseLocation(
    window.location.pathname,
    window.location.search,
  ).visualization;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(CHART_STORAGE_KEY);
  } catch {
    /* storage unavailable: start with the first chart */
  }
  return {
    chart:
      fromUrl?.chart ??
      (stored && isVisualizationChart(stored) ? stored : "fan"),
    focusId: fromUrl?.focusId ?? null,
  };
}

interface VisualizationState {
  chart: VisualizationChart;
  /** Who the charts are about; `null` lets the view choose. */
  focusId: string | null;
  setChart: (chart: VisualizationChart) => void;
  setFocusId: (focusId: string | null) => void;
}

/** What the visualizations page shows. The URL carries it. */
export const useVisualizationStore = create<VisualizationState>((set) => ({
  ...readInitial(),
  setChart: (chart) => {
    try {
      localStorage.setItem(CHART_STORAGE_KEY, chart);
    } catch {
      /* storage unavailable: the in-memory state still works */
    }
    set({ chart });
  },
  setFocusId: (focusId) => set({ focusId }),
}));
