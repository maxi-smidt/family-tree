import { useLayoutEffect, useRef, useState } from "react";

/** Measure the plot itself. The rest of the layout can change without a
 * window resize, for example when names wrap or someone is selected. */
export function useChartSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 450 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const { width: w, height: h } = element.getBoundingClientRect();
      const width = Math.floor(w);
      const height = Math.max(1, Math.floor(h));
      if (width <= 0) return;
      setSize((old) =>
        old.width === width && old.height === height ? old : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size, compact: size.width < 640 };
}
