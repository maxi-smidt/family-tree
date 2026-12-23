import {
  createContext,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";

interface ChartTooltip {
  show: (at: { clientX: number; clientY: number }, content: ReactNode) => void;
  hide: () => void;
}

const ChartTooltipContext = createContext<ChartTooltip>({
  show: () => {},
  hide: () => {},
});

/**
 * One tooltip for every mark of the charts below it. It keeps its own state,
 * so following the pointer never re-renders a chart.
 */
export function ChartTooltipProvider({ children }: { children: ReactNode }) {
  const layer = useRef<ChartTooltip>(null);
  const tooltip = useMemo<ChartTooltip>(
    () => ({
      show: (at, content) => layer.current?.show(at, content),
      hide: () => layer.current?.hide(),
    }),
    [],
  );
  return (
    <ChartTooltipContext value={tooltip}>
      {children}
      <TooltipLayer ref={layer} />
    </ChartTooltipContext>
  );
}

export function useChartTooltip(): ChartTooltip {
  return useContext(ChartTooltipContext);
}

const GAP = 14;
const EDGE = 8;

function TooltipLayer({ ref }: { ref: Ref<ChartTooltip> }) {
  const [tip, setTip] = useState<{
    x: number;
    y: number;
    content: ReactNode;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    show: ({ clientX: x, clientY: y }, content) => setTip({ x, y, content }),
    hide: () => setTip(null),
  }));

  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !tip) return;
    const { offsetWidth, offsetHeight } = element;
    const right = window.innerWidth - offsetWidth - EDGE;
    const above = tip.y - offsetHeight - GAP;
    element.style.left = `${Math.max(EDGE, Math.min(right, tip.x + GAP))}px`;
    const below = Math.min(
      window.innerHeight - offsetHeight - EDGE,
      tip.y + GAP,
    );
    element.style.top = `${Math.max(EDGE, above < EDGE ? below : above)}px`;
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none fixed z-50 max-w-[min(18rem,94vw)] wrap-anywhere rounded-xl border bg-popover px-3 py-2 text-[13px] text-popover-foreground shadow-md"
    >
      {tip.content}
    </div>,
    document.body,
  );
}
