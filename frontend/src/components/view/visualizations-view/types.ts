import type { Branches, FamilyGraph } from "@/lib/family-graph/familyGraph";

/** What every visualization gets from the page. */
export interface ChartProps {
  graph: FamilyGraph;
  /** Who the chart is about. */
  focusId: string;
  branches: Branches;
  /** The person picked in any of the charts, highlighted in all of them. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}
