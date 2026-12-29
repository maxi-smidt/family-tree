import { Columns2, ChevronUp, ChevronDown, Pin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useListSettings, normalizeOrder } from "@/hooks/useListSettings";
import { cn } from "@/lib/utils";
import { COLUMN_TITLE_KEYS } from "./columns";

export function ListCustomizePopover() {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const {
    order,
    hidden,
    pinned,
    toggleColumn,
    togglePinned,
    moveColumn,
    reset,
  } = useListSettings();

  const normalizedOrder = normalizeOrder(order, pinned);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Columns2 />
          {t("customize")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="max-h-(--radix-popover-content-available-height) w-80 overflow-y-auto p-2"
        align="end"
      >
        <div className="flex items-center justify-between px-1 pb-1">
          <span className="text-sm font-medium">{t("customize-title")}</span>
          <Button
            variant="ghost"
            size="sm"
            className="px-2 text-muted-foreground"
            onClick={reset}
          >
            {t("customize-reset")}
          </Button>
        </div>
        <Separator className="mb-2" />
        <div className="space-y-1">
          {normalizedOrder.map((id, index) => {
            const title = t(COLUMN_TITLE_KEYS[id]);
            const isPinned = pinned.includes(id);
            const isVisible = !hidden.includes(id);
            // Pinned columns come first; nothing moves past them.
            const canSwapWith = (other: number) =>
              other >= 0 &&
              other < normalizedOrder.length &&
              pinned.includes(normalizedOrder[other]) === isPinned;
            return (
              <div
                key={id}
                className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/50"
              >
                <Switch
                  id={`col-switch-${id}`}
                  checked={isVisible}
                  onCheckedChange={() => toggleColumn(id)}
                  aria-label={title}
                />
                <label
                  htmlFor={`col-switch-${id}`}
                  className="flex-1 cursor-pointer truncate text-sm"
                >
                  {title}
                </label>
                <div className="flex gap-0.5 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={isPinned}
                    onClick={() => togglePinned(id)}
                    aria-label={t("pin", { column: title })}
                    title={t("pin", { column: title })}
                  >
                    <Pin
                      className={cn(
                        "size-3.5",
                        isPinned
                          ? "fill-current text-primary"
                          : "text-muted-foreground",
                      )}
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"

                    disabled={!canSwapWith(index - 1)}
                    onClick={() => moveColumn(id, "up")}
                    aria-label={t("move-up")}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"

                    disabled={!canSwapWith(index + 1)}
                    onClick={() => moveColumn(id, "down")}
                    aria-label={t("move-down")}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
