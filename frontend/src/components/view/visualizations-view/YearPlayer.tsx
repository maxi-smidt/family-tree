import { Pause, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

interface YearPlayerProps {
  value: number;
  min: number;
  max: number;
  playing: boolean;
  onToggle: () => void;
  onChange: (value: number) => void;
  /** Optional context such as age, alongside the current year. */
  caption?: string;
}

export function YearPlayer({
  value,
  min,
  max,
  playing,
  onToggle,
  onChange,
  caption,
}: YearPlayerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "visualizations-view" });
  const label = playing ? t("pause") : t("play");
  const year = Math.floor(value);
  return (
    <div className="ft-year-player flex items-center gap-3 rounded-xl bg-muted/60 px-3 py-2 tabular-nums">
      <Button
        size="icon-sm"
        className="rounded-full"
        onClick={onToggle}
        aria-label={label}
        title={label}
      >
        {playing ? <Pause /> : <Play className="ml-0.5" />}
      </Button>
      <span className="hidden text-xs text-muted-foreground sm:block">
        {Math.floor(min)}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step="any"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onKeyDown={(event) => {
          const direction = {
            ArrowRight: 1,
            ArrowUp: 1,
            ArrowLeft: -1,
            ArrowDown: -1,
          }[event.key];
          if (!direction) return;
          event.preventDefault();
          onChange(Math.max(min, Math.min(max, value + direction)));
        }}
        aria-label={t("year")}
        aria-valuetext={[year, caption].filter(Boolean).join(", ")}
        className="h-7 min-w-0 flex-1 cursor-pointer accent-primary"
      />
      <span className="hidden text-xs text-muted-foreground sm:block">
        {Math.floor(max)}
      </span>
      <div className="shrink-0 border-l pl-3 text-right text-base leading-tight font-bold text-primary">
        {year}
        {caption && (
          <div className="text-xs font-medium text-muted-foreground">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}
