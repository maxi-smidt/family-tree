import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import "./charts.css";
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
  const { t } = useTranslation(undefined, { keyPrefix: "visualizations-view" });
  const details = (
    <div className="space-y-1.5 text-[13px] leading-snug wrap-anywhere">
      {legend && (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 font-medium text-muted-foreground">
          {legend}
        </ul>
      )}
      {(summary || note) && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {summary && (
            <div className="min-w-0 font-semibold tabular-nums">{summary}</div>
          )}
          {note && <p className="text-muted-foreground">{note}</p>}
        </div>
      )}
    </div>
  );
  return (
    <Card
      role="figure"
      aria-label={title}
      aria-description={description}
      className="ft-chart relative min-h-0 flex-1 gap-2 p-2.5 sm:gap-3 sm:px-4 sm:py-3"
    >
      {controls && (
        <div className="ft-chart-controls flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">
          {controls}
        </div>
      )}
      {children}
      {(legend || summary || note) && (
        <>
          <div className="ft-chart-footer border-t pt-2">{details}</div>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="ft-chart-more h-7 self-end text-xs text-muted-foreground"
                aria-label={t("chart-details")}
              >
                <Info />
                <span>{t("chart-details")}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              className="w-80 max-w-[90vw]"
              aria-label={t("chart-details")}
            >
              {details}
            </PopoverContent>
          </Popover>
        </>
      )}
    </Card>
  );
}

export function LegendItem({
  color,
  children,
  shape = "dot",
}: {
  color: string;
  children: ReactNode;
  shape?: "dot" | "line";
}) {
  return (
    <li className="flex min-w-0 items-center gap-1.5 wrap-anywhere">
      <span
        aria-hidden="true"
        className={
          shape === "line"
            ? "h-1 w-4 shrink-0 rounded-full"
            : "size-2.5 shrink-0 rounded-full"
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
      variant="default"
      size="sm"
      spacing={1}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
      aria-label={label}
      className={`max-w-full flex-wrap rounded-xl bg-muted p-1 ${options.length === 4 ? "max-sm:grid max-sm:w-full max-sm:grid-cols-2" : ""}`}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-auto min-h-7 flex-auto rounded-lg px-2.5 text-[13px] leading-tight whitespace-normal max-sm:py-1 max-sm:px-2 font-semibold text-muted-foreground hover:bg-card/60 data-[state=on]:bg-card data-[state=on]:text-primary data-[state=on]:shadow-sm"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
