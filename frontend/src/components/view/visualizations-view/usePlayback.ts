import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs a year forward to `max` in real time, for charts that can be played.
 * Pressing play at the end starts over from `min`.
 */
export function usePlayback({
  value,
  onChange,
  min,
  max,
  yearsPerSecond,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  yearsPerSecond: number;
}) {
  const [playing, setPlaying] = useState(false);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let before = performance.now();
    let year = latest.current.value;
    const step = (now: number) => {
      // A tab that was in the background shouldn't jump ahead.
      const elapsed = Math.min(60, now - before) / 1000;
      before = now;
      year = Math.min(max, year + elapsed * yearsPerSecond);
      latest.current.onChange(year);
      if (year >= max) setPlaying(false);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, max, yearsPerSecond]);

  const toggle = useCallback(() => {
    if (!playing && latest.current.value >= max - 0.1) {
      latest.current.onChange(min);
      latest.current.value = min;
    }
    setPlaying(!playing);
  }, [playing, min, max]);
  const stop = useCallback(() => setPlaying(false), []);

  return { playing, toggle, stop };
}
