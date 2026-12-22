/** Straight-line mapping from a value range onto pixels. */
export interface LinearScale {
  (value: number): number;
  invert: (pixel: number) => number;
}

export function linearScale(
  [d0, d1]: [number, number],
  [r0, r1]: [number, number],
): LinearScale {
  const factor = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const scale = (value: number) => r0 + (value - d0) * factor;
  scale.invert = (pixel: number) =>
    factor === 0 ? d0 : d0 + (pixel - r0) / factor;
  return scale;
}

/** Round values covering `[from, to]`, at most `max` of them. */
export function niceTicks(from: number, to: number, max: number): number[] {
  const span = to - from;
  if (span <= 0 || max < 1) return [];
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  const step = steps.find((s) => span / s <= max) ?? 1000;
  const ticks: number[] = [];
  for (let v = Math.ceil(from / step) * step; v <= to; v += step) ticks.push(v);
  return ticks;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
