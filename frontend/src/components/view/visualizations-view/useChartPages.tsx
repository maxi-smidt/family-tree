import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

const PAGER_HEIGHT = 34;

/** Keep the complete plot together whenever it fits. If individual labels
 * would overlap, offer pages with a consistent scale and repeat the axis. */
export function useChartPages(
  count: number,
  space: number,
  minRow: number,
  key: string,
  initialRow = 0,
) {
  const { t } = useTranslation(undefined, { keyPrefix: "visualizations-view" });
  const [position, setPosition] = useState<{ key: string; first: number }>();
  const paged = count > 1 && count * minRow > space;
  const height = Math.max(1, space - (paged ? PAGER_HEIGHT : 0));
  const capacity = Math.max(1, Math.floor(height / minRow));
  const pages = Math.max(1, Math.ceil(count / capacity));
  // Distribute rows equally so the last page isn't just one stretched row.
  const size = Math.max(1, Math.ceil(count / pages));
  const target = position?.key === key ? position.first : initialRow;
  const page = Math.max(0, Math.min(pages - 1, Math.floor(target / size)));
  const start = page * size;
  const end = Math.min(start + size, count);
  const controls = paged && (
    <div
      style={{ height: PAGER_HEIGHT }}
      className="flex items-center justify-center gap-2"
    >
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("previous-page")}
        disabled={!page}
        onClick={() => setPosition({ key, first: start - size })}
      >
        <ChevronLeft />
      </Button>
      <span className="text-xs font-semibold tabular-nums" aria-live="polite">
        {page + 1} / {pages}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("next-page")}
        disabled={page + 1 >= pages}
        onClick={() => setPosition({ key, first: start + size })}
      >
        <ChevronRight />
      </Button>
    </div>
  );
  return { start, end, height, controls };
}
