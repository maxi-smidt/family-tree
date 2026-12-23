/**
 * Values arrive in increasing x order. Keep the last x in each lane and
 * reuse it as soon as a dot fits. Extra lanes expand the row instead of
 * hiding everyone behind a single dot when many people have the same value.
 */
export function dotPlot(xs: number[]) {
  const layout = (step: number) => {
    const ends: number[] = [];
    const offsets = xs.map((x) => {
      let lane = ends.findIndex((end) => x - end >= step);
      if (lane === -1) lane = ends.length;
      ends[lane] = x;
      return (lane % 2 ? -1 : 1) * Math.ceil(lane / 2) * step;
    });
    const spread = Math.max(0, ...offsets.map(Math.abs));
    return {
      offsets,
      height: Math.max(88, spread * 2 + 36),
      radius: step / 2 - 0.6,
    };
  };
  for (const step of [14, 11, 9]) {
    const row = layout(step);
    if (row.height <= 100) return row;
  }
  return layout(7);
}
