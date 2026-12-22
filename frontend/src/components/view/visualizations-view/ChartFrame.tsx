import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

interface ChartFrameProps {
  title: string;
  description: string;
  controls?: ReactNode;
  legend?: ReactNode;
  /** What the chart shows in words; read out as it changes on demand only. */
  summary?: ReactNode;
  /** Who is left out, and why. */
  note?: ReactNode;
  children: ReactNode;
}

/** The card around every visualization: what it is, its controls, its key. */
export function ChartFrame({
  title,
  description,
  controls,
  legend,
  summary,
  note,
  children,
}: ChartFrameProps) {
  return (
    // Not clipped, so the river's time axis can stick to the page while
    // scrolling through a tall family.
    <Card className="gap-4 px-4 py-5 md:px-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-60 flex-1 space-y-1">
          <h2 className="text-base font-bold">{title}</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {description}
          </p>
        </div>
        {controls && (
          <div className="flex flex-wrap items-center gap-2">{controls}</div>
        )}
      </div>
      {children}
      {legend && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
          {legend}
        </ul>
      )}
      {summary && <p className="text-sm">{summary}</p>}
      {note && <p className="text-[13px] text-muted-foreground">{note}</p>}
    </Card>
  );
}

export function LegendItem({
  color,
  children,
  shape = "square",
}: {
  color: string;
  children: ReactNode;
  shape?: "square" | "line";
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={
          shape === "line"
            ? "h-1 w-4 rounded-full"
            : "size-3 rounded-[3px] ring-1 ring-border"
        }
        style={{ backgroundColor: color }}
      />
      {children}
    </li>
  );
}

/** One of a few ways to look at the same chart. */
export function ChartOptions<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="chip"
      size="sm"
      spacing={1}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
      aria-label={label}
      className="flex-wrap"
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
