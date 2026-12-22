/** The charts on the visualizations page, in the order they are offered. */
export const VISUALIZATION_CHARTS = [
  "fan",
  "river",
  "life",
  "surnames",
  "galaxy",
  "generations",
] as const;

export type VisualizationChart = (typeof VISUALIZATION_CHARTS)[number];

export function isVisualizationChart(
  value: string,
): value is VisualizationChart {
  return VISUALIZATION_CHARTS.some((chart) => chart === value);
}
