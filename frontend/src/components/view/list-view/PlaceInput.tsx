import { useId, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Loader2, MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { useGeocodePreview } from "@/hooks/useGeocodePreview";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { GeocodeCandidate } from "@/types/geocode";
import { canEditArea } from "@/utils/accessLevels";
import { knownPlaces, matchingPlaces, placeName } from "./places";

interface PlaceInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Saves the text, together with the spot on the map if one was picked. */
  onCommit: (value: string, spot?: GeocodeCandidate) => void;
  onCancel: () => void;
  className?: string;
}

interface Option {
  key: string;
  label: string;
  icon?: ReactNode;
  pick: () => void;
}

/**
 * A place cell while it is edited: shows which place the text stands for on
 * the map, and offers the places this tree already uses.
 */
export function PlaceInput({
  value,
  onChange,
  onCommit,
  onCancel,
  className,
}: PlaceInputProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { t: tGeocode } = useTranslation(undefined, {
    keyPrefix: "common.geocode",
  });
  const listId = useId();
  const members = useMemberStore((s) => s.members);
  const tree = useWorkspaceStore((s) => s.selectedTree);
  const searchLocations = useGeocodeStore((s) => s.searchLocations);
  // The map belongs to the events, and so do corrections to it.
  const mapEnabled = !tree?.restrictions?.includes("events");
  const canSearch = mapEnabled && canEditArea(tree, "events");

  const [original] = useState(value);
  const [active, setActive] = useState(-1);
  const [search, setSearch] = useState<{
    text: string;
    results: GeocodeCandidate[] | null;
  } | null>(null);

  const text = value.trim();
  const { status, displayName, spot } = useGeocodePreview(text, mapEnabled);

  const places = useMemo(() => knownPlaces(members), [members]);
  const known = text === original.trim() ? [] : matchingPlaces(places, text);

  const pickSpot = (candidate: GeocodeCandidate) =>
    onCommit(placeName(candidate.display_name), candidate);

  // OpenStreetMap asks not to be searched on every key, so this is a click.
  const searchMore = async () => {
    setSearch({ text, results: null });
    const results = await searchLocations(text);
    setSearch((now) => (now?.text === text ? { text, results } : now));
  };
  const searched = search?.text === text ? search : null;

  const pin = <MapPin aria-hidden="true" className="text-primary" />;
  const onMap: Option[] = [];
  if (searched?.results) {
    const seen = new Set<string>();
    for (const candidate of searched.results) {
      const label = placeName(candidate.display_name);
      if (seen.has(label)) continue;
      seen.add(label);
      onMap.push({
        key: `spot ${label}`,
        label,
        icon: pin,
        pick: () => pickSpot(candidate),
      });
    }
  } else if (status === "found" && spot) {
    onMap.push({
      key: "found",
      label: placeName(displayName ?? "") || tGeocode("found"),
      icon: pin,
      pick: () => (displayName ? pickSpot(spot) : onCommit(text)),
    });
  }
  if (canSearch && !searched && status !== "checking") {
    onMap.push({
      key: "search",
      label: t("place.search-more"),
      icon: <Search aria-hidden="true" />,
      pick: () => void searchMore(),
    });
  }
  const inTree: Option[] = known.map((place) => ({
    key: `known ${place}`,
    label: place,
    pick: () => onCommit(place),
  }));
  const options = [...onMap, ...inTree];
  const optionId = (index: number) => `${listId}-${index}`;

  const renderOption = (option: Option, index: number) => (
    <div
      key={option.key}
      id={optionId(index)}
      role="option"
      aria-selected={index === active}
      className={cn(
        "flex cursor-pointer items-start gap-2 rounded-sm px-2 py-1.5 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0",
        index === active && "bg-accent text-accent-foreground",
      )}
      onMouseMove={() => setActive(index)}
      onClick={option.pick}
    >
      {option.icon}
      <span className="min-w-0 break-words">{option.label}</span>
    </div>
  );

  const note = !mapEnabled
    ? null
    : searched
      ? searched.results === null
        ? { busy: true, label: t("place.searching") }
        : searched.results.length === 0
          ? { busy: false, label: t("place.none-found") }
          : null
      : status === "checking"
        ? { busy: true, label: tGeocode("checking") }
        : status === "not-found"
          ? { busy: false, label: tGeocode("not-found") }
          : null;

  const heading = "px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground";

  return (
    <Popover open={text !== "" && (options.length > 0 || note !== null)}>
      <PopoverAnchor asChild>
        <Input
          size="sm"
          autoFocus
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          className={className}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setActive(-1);
          }}
          onBlur={() => onCommit(value)}
          onKeyDown={(event) => {
            const { key } = event;
            if (key === "Enter") {
              event.preventDefault();
              if (options[active]) options[active].pick();
              else onCommit(value);
            } else if (key === "Escape") {
              event.preventDefault();
              onCancel();
            } else if (
              (key === "ArrowDown" || key === "ArrowUp") &&
              options.length > 0
            ) {
              event.preventDefault();
              // One stop before the first option is the text itself.
              const stops = options.length + 1;
              const step = key === "ArrowDown" ? 1 : -1;
              setActive(((active + 1 + step + stops) % stops) - 1);
            }
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        // Lines up with the cell around the text.
        alignOffset={-12}
        sideOffset={20}
        collisionPadding={12}
        className="w-80 p-1 text-sm"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        // The text keeps the focus; losing it would save and close the cell.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div id={listId} role="listbox" aria-label={t("place.suggestions")}>
          {(note || onMap.length > 0) && (
            <div role="group" aria-label={t("place.on-map")}>
              <div className={heading} aria-hidden="true">
                {t("place.on-map")}
              </div>
              {note && (
                <div
                  role="status"
                  className="flex items-start gap-2 px-2 py-1.5 text-muted-foreground [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
                >
                  {note.busy ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <AlertCircle
                      aria-hidden="true"
                      className="text-amber-600"
                    />
                  )}
                  {note.label}
                </div>
              )}
              {onMap.map(renderOption)}
            </div>
          )}
          {inTree.length > 0 && (
            <div role="group" aria-label={t("place.in-tree")}>
              <div className={heading} aria-hidden="true">
                {t("place.in-tree")}
              </div>
              {inTree.map((option, index) =>
                renderOption(option, onMap.length + index),
              )}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
