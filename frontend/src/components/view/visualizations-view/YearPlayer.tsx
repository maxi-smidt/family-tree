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
  /** Shown after the slider, e.g. the year or an age. */
  caption: string;
}

/** Play button and time slider, as on the map. */
export function YearPlayer({
  value,
  min,
  max,
  playing,
  onToggle,
  onChange,
  caption,
}: YearPlayerProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const label = playing ? t("pause") : t("play");
  return (
    <div className="flex items-center gap-3">
      <Button
        size="icon-sm"
        className="shrink-0"
        onClick={onToggle}
        aria-label={label}
        title={label}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <input
        type="range"
        min={min}
        max={max}
        step="any"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={t("year")}
        aria-valuetext={caption}
        className="min-w-0 flex-1 accent-primary"
      />
      <span className="min-w-14 shrink-0 text-right text-sm font-semibold tabular-nums">
        {caption}
      </span>
    </div>
  );
}
