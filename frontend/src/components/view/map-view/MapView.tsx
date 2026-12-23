import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import L from "leaflet";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  useMapEvent,
} from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useDeferredStoreLoad } from "@/hooks/useDeferredStoreLoad";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { PartialDatePicker } from "@/components/ui/partial-date-picker";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { SearchInput } from "@/components/shared/SearchInput";
import { MemberPicker } from "@/components/shared/member-sheet/MemberPicker";
import {
  MapPin,
  CalendarRange,
  UserRound,
  LocateFixed,
  X,
  Play,
  Pause,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ViewLayout } from "@/components/layout/ViewLayout";
import { useTranslation } from "react-i18next";
import { formatDate, formatDateWithFallback, getYear } from "@/utils/dateUtils";
import { getEventTypeLabel, getEventTypeInfo } from "@/types/eventTypes";
import { GeocodeCandidate, GeocodeResult } from "@/types/geocode";
import { Member } from "@/types/member";
import type { Translate } from "@/i18n/types";
import {
  familyMoves,
  lineageOf,
  type Coordinate,
} from "@/lib/family-graph/familyMoves";
import {
  FamilyMovesLayer,
  FamilyMovesLegend,
  highlightedSince,
} from "./FamilyMovesLayer";
import { MapBackdrop } from "./MapBackdrop";
import "./map.css";
import { MemberNameLink } from "./MemberNameLink";

// Fix Leaflet default icon paths in bundler environments
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)
  ._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
});

type LocationType =
  "event" | "birthplace" | "hometown" | "cemetery" | "places-lived";

const LOCATION_COLORS: Record<LocationType, string> = {
  event: "var(--color-map-event)",
  birthplace: "var(--color-map-birthplace)",
  hometown: "var(--color-map-hometown)",
  cemetery: "var(--color-map-cemetery)",
  "places-lived": "var(--color-map-places-lived)",
};

const LOCATION_TYPES: LocationType[] = [
  "event",
  "birthplace",
  "hometown",
  "cemetery",
  "places-lived",
];

// Order used when picking which color shows first in the icon
const TYPE_PRIORITY: LocationType[] = [
  "event",
  "birthplace",
  "places-lived",
  "hometown",
  "cemetery",
];

// CSS background for a disc that summarizes a set of location types, shared by
// the map markers and the location-type filter so both read the same visual
// language: a light-gray fill when the set is empty, a solid fill for a single
// type, or equal conic-gradient segments (in TYPE_PRIORITY order) for several.
function typeSwatchBackground(types: LocationType[]): string {
  const sorted = [...new Set(types)].sort(
    (a, b) => TYPE_PRIORITY.indexOf(a) - TYPE_PRIORITY.indexOf(b),
  );
  if (sorted.length === 0) return "var(--muted)";
  if (sorted.length === 1) return LOCATION_COLORS[sorted[0]];
  return `conic-gradient(${sorted
    .map((t, i) => {
      const from = (i / sorted.length) * 360;
      const to = ((i + 1) / sorted.length) * 360;
      return `${LOCATION_COLORS[t]} ${from}deg ${to}deg`;
    })
    .join(", ")})`;
}

interface LinkedMember {
  id: string;
  name: string;
}

interface LocationItem {
  type: LocationType;
  // Member-based items (birthplace/hometown/cemetery/places-lived): the
  // member this entry belongs to, so the popup name can link back to them.
  memberId?: string;
  memberName?: string;
  // Events: the linked members, so each name can link back individually.
  linkedMembers?: LinkedMember[];
  eventType?: string;
  date?: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  description?: string | null;
}

interface LocationGroup {
  location: string;
  coord: GeocodeResult;
  items: LocationItem[];
  types: LocationType[];
}

// One place a failed-to-geocode location string is referenced, so the
// unresolved-locations popover can point the user at the record(s) that need
// fixing instead of just naming the string.
interface UnresolvedUsage {
  kind: "member" | "event";
  fieldLabelKey: string; // legend-{type} for members, event type label for events
  label: string; // member name, or event type label
  date?: string | null;
  memberId?: string;
}

interface UnresolvedLocation {
  location: string;
  usages: UnresolvedUsage[];
}

// Keep the hit target constant while the visible dot grows with the number
// of records at the place. Use DOM text for names entered by the family.
function createGroupIcon(
  types: LocationType[],
  count: number,
  ariaLabel: string,
  name: string,
  moves: boolean,
) {
  const size = Math.min(24, Math.round(6 + 4 * Math.sqrt(count)));
  const pin = document.createElement("span");
  pin.className = "ft-map-pin";
  pin.setAttribute("role", "img");
  pin.setAttribute("aria-label", ariaLabel);
  pin.style.width = pin.style.height = size + "px";
  if (!moves) pin.style.background = typeSwatchBackground(types);
  const label = document.createElement("span");
  label.className = "ft-map-label";
  label.setAttribute("aria-hidden", "true");
  label.textContent = name.split(",")[0].trim() || name;
  pin.append(label);
  return L.divIcon({
    html: pin,
    className: "ft-map-target",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -size / 2],
  });
}

const clusterRadius = (zoom: number) => (zoom < 5 ? 34 : zoom < 6 ? 23 : 10);

// Clusters use one accent disc with the count, matching the app's badges
// rather than Leaflet.markercluster's default green/yellow/orange bubbles.
function createClusterIcon(cluster: { getChildCount: () => number }) {
  const count = cluster.getChildCount();
  return L.divIcon({
    html: `<div class="ft-map-cluster">${count > 999 ? "999+" : count}</div>`,
    className: "",
    iconSize: [26, 26],
  });
}

// A small disc showing the active filter colors: a conic-
// gradient ring of the selected location-type colors around a hollow center,
// or a light-gray disc when nothing is selected. Used as the location-type
// filter's single combined preview.
function TypeSwatch({
  types,
  size = 16,
}: {
  types: LocationType[];
  size?: number;
}) {
  const inner = Math.round(size * 0.7);
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: "50%",
        background: typeSwatchBackground(types),
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: inner,
          height: inner,
          borderRadius: "50%",
          background: "var(--background)",
        }}
      />
    </span>
  );
}

function FitBounds({
  groups,
  morePoints,
  fitSignal,
  suppress,
}: {
  groups: LocationGroup[];
  // Places without a marker that belong in view, e.g. where a move started.
  morePoints: Coordinate[];
  fitSignal: number;
  // While a cross-view "show on map" request (#554) is pending/being
  // consumed, `MapFocus` owns the viewport for that one interaction — skip
  // fitting entirely so it can't win a race against `MapFocus`'s `setView`
  // (e.g. the member-select side effect of a focus request would otherwise
  // also bump `fitSignal` here and re-fit to that member's *entire* bounds,
  // yanking the view back out right after `MapFocus` zoomed in).
  suppress: boolean;
}) {
  const map = useMap();
  // Fit once, the first time points become available, so toggling a legend
  // chip or picking a member doesn't yank the user's pan/zoom away. Further
  // fits only happen when `fitSignal` changes (the explicit recenter button).
  const hasFitRef = useRef(false);
  const lastSignalRef = useRef(fitSignal);

  useEffect(() => {
    if (suppress) {
      // Count a suppressed run as "already fit" so that lifting suppression
      // later doesn't get treated as the very first eligible run — without
      // this, `hasFitRef` would still be false the moment `suppress` flips
      // back off, and this effect would immediately fit to all bounds right
      // after `MapFocus` finished zooming to its specific location.
      hasFitRef.current = true;
      lastSignalRef.current = fitSignal;
      return;
    }
    if (groups.length === 0 && morePoints.length === 0) return;
    const signalChanged = lastSignalRef.current !== fitSignal;
    if (hasFitRef.current && !signalChanged) return;
    const points = groups
      .filter((g) => g.coord.lat !== null && g.coord.lon !== null)
      .map((g) => [g.coord.lat!, g.coord.lon!] as [number, number])
      .concat(morePoints.map(({ lat, lon }) => [lat, lon]));
    if (points.length > 0) {
      // Toggling moves adds a legend below the map. Leaflet caches the
      // previous size until its next resize, which can clip the outer pins.
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(points), { padding: [42, 48], maxZoom: 9 });
      hasFitRef.current = true;
      lastSignalRef.current = fitSignal;
    }
  }, [groups, morePoints, map, fitSignal, suppress]);
  return null;
}

// Handles a cross-view "show on map" request (#554): once the requested
// location resolves to a coordinate present in `groups`, pans/zooms the map
// there and opens that marker's popup, then clears the request so it only
// fires once. If the coordinate isn't resolved yet (geocoding still
// in-flight), it just waits — the effect re-runs as `coords`/`focus` change.
// A consumed-ref guards against re-firing for the same request object.
//
// Matching is done by *resolved coordinate*, not by raw location string:
// a `LocationGroup` only keeps whichever raw string was inserted into it
// first, so a different string that geocodes to the same place (e.g. an
// event's "Springfield" vs a member's "Springfield, Illinois") would never
// string-match the group's `location` even though it's the exact same
// marker. Resolving `focus.location` through the geocode `coords` map first
// and then comparing coordinates handles that correctly.
function MapFocus({
  focus,
  groups,
  coords,
  markerRefs,
  onConsumed,
}: {
  focus: { location: string; memberId?: string } | null;
  groups: LocationGroup[];
  coords: Map<string, GeocodeResult>;
  markerRefs: Map<string, L.Marker>;
  onConsumed: () => void;
}) {
  const map = useMap();
  const consumedRef = useRef<typeof focus>(null);

  useEffect(() => {
    if (!focus || consumedRef.current === focus) return;
    const resolved = coords.get(focus.location);
    if (!resolved?.resolved || resolved.lat === null || resolved.lon === null) {
      return;
    }
    const key = `${resolved.lat.toFixed(5)},${resolved.lon.toFixed(5)}`;
    const group = groups.find(
      (g) =>
        g.coord.lat !== null &&
        g.coord.lon !== null &&
        `${g.coord.lat.toFixed(5)},${g.coord.lon.toFixed(5)}` === key,
    );
    if (!group) return;

    consumedRef.current = focus;
    map.setView([resolved.lat, resolved.lon], 13);
    // Give Leaflet a tick to settle the view (and any cluster
    // unspiderfying) before opening the popup on the target marker. Calling
    // `onConsumed` (which clears the request in the store) re-renders this
    // component with `focus` now null — if the timeout were tied to this
    // effect's cleanup, that re-render would cancel it before it fires, so it
    // deliberately outlives the effect instead of being cleared on rerun.
    setTimeout(() => {
      markerRefs.get(key)?.openPopup();
    }, 250);
    onConsumed();
  }, [focus, groups, coords, map, markerRefs, onConsumed]);

  return null;
}

// A member-based popup line (birthplace/hometown/cemetery/places-lived): the
// member's clickable name plus the places-lived period, if any.
function MemberPopupItem({
  item,
  t,
  onShowMember,
}: {
  item: LocationItem;
  t: (key: string) => string;
  onShowMember: (memberId: string) => void;
}) {
  return (
    <div className="space-y-0.5">
      <div>
        {item.memberId && item.memberName ? (
          <MemberNameLink
            id={item.memberId}
            name={item.memberName}
            title={t("show-in-tree")}
            onShowMember={onShowMember}
          />
        ) : (
          item.memberName
        )}
      </div>
      {item.type === "places-lived" && (item.dateFrom || item.dateTo) && (
        <p className="text-xs text-muted-foreground">
          {item.dateFrom && item.dateTo
            ? `${formatDate(item.dateFrom)} – ${formatDate(item.dateTo)}`
            : item.dateFrom
              ? `${t("from")} ${formatDate(item.dateFrom)}`
              : `${t("until")} ${formatDate(item.dateTo)}`}
        </p>
      )}
      {(item.type === "birthplace" || item.type === "cemetery") &&
        item.date && (
          <p className="text-xs text-muted-foreground">
            {formatDate(item.date)}
          </p>
        )}
    </div>
  );
}

// An event popup line: the existing icon + type label + date + description,
// with the linked member names rendered as individually clickable links.
function EventPopupItem({
  item,
  t,
  i18nT,
  onShowMember,
}: {
  item: LocationItem;
  t: (key: string) => string;
  i18nT: (key: string) => string;
  onShowMember: (memberId: string) => void;
}) {
  const { icon: Icon } = item.eventType
    ? getEventTypeInfo(item.eventType)
    : { icon: MapPin };
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="w-3 h-3 shrink-0" />
        {item.eventType && getEventTypeLabel(item.eventType, i18nT)}
        {item.date && (
          <>
            {" · "}
            {formatDateWithFallback(item.date, i18nT)}
          </>
        )}
      </div>
      {item.linkedMembers && item.linkedMembers.length > 0 && (
        <div className="text-xs">
          {item.linkedMembers.map((m, i) => (
            <span key={m.id}>
              {i > 0 && ", "}
              <MemberNameLink
                id={m.id}
                name={m.name}
                title={t("show-in-tree")}
                onShowMember={onShowMember}
              />
            </span>
          ))}
        </div>
      )}
      {item.description && (
        <p className="text-xs text-muted-foreground">{item.description}</p>
      )}
    </div>
  );
}

// Listens for map clicks and reports the clicked lat/lon to the parent. Must
// be rendered as a child of MapContainer (react-leaflet hooks require the
// map context), which is why it's a tiny standalone component rather than
// inline logic in LocationFixDialog.
function PinDropListener({
  onPick,
}: {
  onPick: (lat: number, lon: number) => void;
}) {
  useMapEvent("click", (e) => {
    onPick(e.latlng.lat, e.latlng.lng);
  });
  return null;
}

// Dialog opened from the unresolved-locations popover's "Fix" button. Lets
// the user correct a location that failed to geocode by either picking a
// Nominatim suggestion for an edited search string, or dropping a pin on a
// small embedded map. Confirming either tab calls overrideLocation, which
// persists a `manual=true` row in the global geocode cache (never
// re-geocoded) and updates the local coords map so the marker appears
// immediately and the location drops out of the unresolved list.
function LocationFixDialog({
  location,
  open,
  onOpenChange,
  t,
  searchLocations,
  overrideLocation,
}: {
  location: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  t: Translate;
  searchLocations: (query: string) => Promise<GeocodeCandidate[]>;
  overrideLocation: (
    location: string,
    lat: number,
    lon: number,
    displayName?: string,
  ) => Promise<void>;
}) {
  const [query, setQuery] = useState(location);
  const [candidates, setCandidates] = useState<GeocodeCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lon: number } | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset local state whenever the dialog is (re)opened for a location.
  useEffect(() => {
    if (open) {
      setQuery(location);
      setCandidates([]);
      setSearched(false);
      setPin(null);
    }
  }, [open, location]);

  const handleSearch = async () => {
    setSearching(true);
    try {
      const results = await searchLocations(query);
      setCandidates(results);
      setSearched(true);
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmCandidate = async (candidate: GeocodeCandidate) => {
    setSaving(true);
    try {
      await overrideLocation(
        location,
        candidate.lat,
        candidate.lon,
        candidate.display_name,
      );
      onOpenChange(false);
    } catch {
      // overrideLocation already toasts; keep the dialog open to retry.
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPin = async () => {
    if (!pin) return;
    setSaving(true);
    try {
      await overrideLocation(location, pin.lat, pin.lon);
      onOpenChange(false);
    } catch {
      // overrideLocation already toasts; keep the dialog open to retry.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("fix-location-title", { location })}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="search">
          <TabsList className="w-full">
            <TabsTrigger value="search">{t("fix-tab-search")}</TabsTrigger>
            <TabsTrigger value="pin">{t("fix-tab-pin")}</TabsTrigger>
          </TabsList>
          <TabsContent value="search" className="space-y-3">
            <div className="flex gap-2">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("fix-search-placeholder")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSearch();
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleSearch()}
                disabled={searching || !query.trim()}
              >
                {searching ? <Spinner /> : t("fix-search-button")}
              </Button>
            </div>
            {searched && candidates.length === 0 && !searching && (
              <p className="text-sm text-muted-foreground">
                {t("fix-no-results")}
              </p>
            )}
            {candidates.length > 0 && (
              <ul className="space-y-1 max-h-48 overflow-y-auto">
                {candidates.map((candidate, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="w-full text-left text-sm rounded-md border px-3 py-2 hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
                      onClick={() => void handleConfirmCandidate(candidate)}
                      disabled={saving}
                    >
                      {candidate.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
          <TabsContent value="pin" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("fix-drop-pin-hint")}
            </p>
            <div
              className="rounded-lg overflow-hidden border border-border"
              style={{ height: 320 }}
            >
              <MapContainer
                center={[20, 0]}
                zoom={2}
                style={{ height: "100%", width: "100%" }}
                scrollWheelZoom
              >
                <TileLayer
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                  detectRetina
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                />
                <PinDropListener onPick={(lat, lon) => setPin({ lat, lon })} />
                {pin && (
                  <Marker
                    position={[pin.lat, pin.lon]}
                    draggable
                    eventHandlers={{
                      dragend: (e) => {
                        const marker = e.target as L.Marker;
                        const { lat, lng } = marker.getLatLng();
                        setPin({ lat, lon: lng });
                      },
                    }}
                  />
                )}
              </MapContainer>
            </div>
            {pin && (
              <p className="text-sm text-muted-foreground">
                {t("fix-selected-coords", {
                  lat: pin.lat.toFixed(5),
                  lon: pin.lon.toFixed(5),
                })}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t("cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirmPin()}
                disabled={!pin || saving}
              >
                {saving ? <Spinner /> : t("fix-confirm")}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// Footer control replacing the old plain-text "unlocatable" count: a
// muted trigger button that opens a scrollable list of every location string
// that failed to geocode, each with where it's used (member field / event)
// and a per-location retry button that evicts + re-requests just that one,
// plus a "Fix" button that opens LocationFixDialog for a manual correction.
function UnresolvedLocationsPopover({
  unresolvedLocations,
  t,
  i18nT,
  onShowMember,
  onRetry,
  searchLocations,
  overrideLocation,
}: {
  unresolvedLocations: UnresolvedLocation[];
  t: Translate;
  i18nT: (key: string) => string;
  onShowMember: (memberId: string) => void;
  onRetry: (location: string) => void;
  searchLocations: (query: string) => Promise<GeocodeCandidate[]>;
  overrideLocation: (
    location: string,
    lat: number,
    lon: number,
    displayName?: string,
  ) => Promise<void>;
}) {
  const [fixLocation, setFixLocation] = useState<string | null>(null);
  if (unresolvedLocations.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-sm text-muted-foreground underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none mt-2"
        >
          {t("unresolved-locations-count", {
            count: unresolvedLocations.length,
          })}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="px-3 py-2 border-b text-sm font-medium">
          {t("unresolved-locations-title")}
        </div>
        <div className="max-h-72 overflow-y-auto divide-y">
          {unresolvedLocations.map(({ location, usages }) => (
            <div key={location} className="p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium break-words">
                  {location}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1"
                    onClick={() => setFixLocation(location)}
                    aria-label={t("fix-location")}
                    title={t("fix-location")}
                  >
                    <Wrench className="h-3 w-3" />
                    {t("fix-location")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1"
                    onClick={() => onRetry(location)}
                    aria-label={t("retry-location", { location })}
                    title={t("retry-location", { location })}
                  >
                    <RefreshCw className="h-3 w-3" />
                    {t("retry")}
                  </Button>
                </div>
              </div>
              <ul className="space-y-1">
                {usages.map((usage, i) => (
                  <li
                    key={i}
                    className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap"
                  >
                    <span>
                      {t("used-in", { field: t(usage.fieldLabelKey) })}
                    </span>
                    {usage.kind === "member" && usage.memberId ? (
                      <MemberNameLink
                        id={usage.memberId}
                        name={usage.label}
                        title={t("show-in-tree")}
                        onShowMember={onShowMember}
                      />
                    ) : (
                      <span className="font-medium">{usage.label}</span>
                    )}
                    {usage.date && (
                      <span>· {formatDateWithFallback(usage.date, i18nT)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </PopoverContent>
      {fixLocation !== null && (
        <LocationFixDialog
          location={fixLocation}
          open={fixLocation !== null}
          onOpenChange={(open) => {
            if (!open) setFixLocation(null);
          }}
          t={t}
          searchLocations={searchLocations}
          overrideLocation={overrideLocation}
        />
      )}
    </Popover>
  );
}

export const MapView = () => {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "map-view.view",
  });
  const { members } = useMemberStore();
  const setPendingLocateMemberId = useMemberStore(
    (s) => s.setPendingLocateMemberId,
  );
  const navigateTo = useNavigationStore((s) => s.navigateTo);
  const pendingMapFocus = useNavigationStore((s) => s.pendingMapFocus);
  const clearMapFocus = useNavigationStore((s) => s.clearMapFocus);
  const {
    events,
    refreshEvents,
    initialized: eventsInitialized,
  } = useEventStore();
  const {
    coords,
    resolveLocations,
    retryLocations,
    searchLocations,
    overrideLocation,
  } = useGeocodeStore();
  const geocodePending = useGeocodeStore((s) => s.pendingCount > 0);

  useDeferredStoreLoad(eventsInitialized, refreshEvents);

  const [selectedMemberId, setSelectedMemberId] = useState<string | "all">(
    "all",
  );
  const [placeQuery, setPlaceQuery] = useState("");
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [visibleLocationTypes, setVisibleLocationTypes] =
    useState<LocationType[]>(LOCATION_TYPES);
  const [fitSignal, setFitSignal] = useState(0);
  const [showLifePath, setShowLifePath] = useState(true);
  const [showMoves, setShowMoves] = useState(false);
  const [asOfYear, setAsOfYear] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  // Whether the user has moved the always-visible time slider off its default
  // (latest) position. Until they do, we keep it pinned to the newest year so
  // deferred-loading data (events arrive after members) never hides anything.
  const [sliderTouched, setSliderTouched] = useState(false);
  const prevMemberRef = useRef<string | "all">(selectedMemberId);
  // Marker instances keyed by the same `${lat.toFixed(5)},${lon.toFixed(5)}`
  // coordinate key used for each `Marker`'s `key`/grouping, so a cross-view
  // "show on map" request (#554) can open that exact marker's popup once its
  // location has resolved. Populated via each `Marker`'s `ref` callback.
  const markerRefsRef = useRef<Map<string, L.Marker>>(new Map());
  const visibleLocationTypeSet = useMemo(
    () => new Set(visibleLocationTypes),
    [visibleLocationTypes],
  );

  // Every 4-digit year present anywhere in the tree's dates, used to bound the
  // time slider. Parses only the leading year from partial-ISO strings.
  const [minYear, maxYear] = useMemo(() => {
    let min: number | null = null;
    let max: number | null = null;
    const consider = (value: string | null | undefined) => {
      if (!value) return;
      const match = /^(\d{4})/.exec(value);
      if (!match) return;
      const year = Number(match[1]);
      if (min === null || year < min) min = year;
      if (max === null || year > max) max = year;
    };
    for (const m of members) {
      consider(m.date.birth);
      consider(m.date.death);
      for (const p of m.placesLived) {
        consider(p.from);
        consider(p.to);
      }
    }
    for (const e of events) {
      consider(e.date);
    }
    return [min, max];
  }, [members, events]);

  const timeSliderAvailable = minYear !== null && maxYear !== null;

  // Keep the slider pinned to the latest year until the user drags it, so it
  // both initializes correctly and follows maxYear as deferred data widens the
  // range. Once touched, the user's chosen year is left alone.
  useEffect(() => {
    if (!sliderTouched && maxYear !== null) setAsOfYear(maxYear);
  }, [sliderTouched, maxYear]);

  // Advance asOfYear by one year on an interval while playing; stop at maxYear.
  // Cleaned up on unmount / pause.
  useEffect(() => {
    if (!isPlaying || maxYear === null) return;
    const interval = setInterval(() => {
      setAsOfYear((prev) => {
        const current = prev ?? maxYear;
        if (current >= maxYear) {
          setIsPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 700);
    return () => clearInterval(interval);
  }, [isPlaying, maxYear]);

  // Play/pause. Pressing play while already parked at the latest year rewinds
  // to the earliest year and plays the whole range again.
  const togglePlay = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    setSliderTouched(true);
    if (asOfYear !== null && maxYear !== null && asOfYear >= maxYear) {
      setAsOfYear(minYear);
    }
    setIsPlaying(true);
  };

  // The as-of-year bound (end of that year, so the whole year is included)
  // combined with any manual "to" date filter by taking the more restrictive
  // (earlier) of the two — both compare as plain strings over partial ISO. At
  // the latest year the slider imposes no restriction of its own.
  const effectiveDateTo = useMemo(() => {
    if (asOfYear === null || maxYear === null || asOfYear >= maxYear) {
      return dateTo;
    }
    const sliderBound = `${asOfYear}-12-31`;
    if (dateTo && dateTo < sliderBound) return dateTo;
    return sliderBound;
  }, [asOfYear, maxYear, dateTo]);

  const sliderMovedBack =
    asOfYear !== null && maxYear !== null && asOfYear < maxYear;

  const hasActiveFilters =
    selectedMemberId !== "all" ||
    dateFrom !== null ||
    dateTo !== null ||
    sliderMovedBack;

  const clearFilters = () => {
    setSelectedMemberId("all");
    setDateFrom(null);
    setDateTo(null);
    setSliderTouched(false);
    setAsOfYear(maxYear);
    setIsPlaying(false);
  };

  const showMemberInTree = (memberId: string) => {
    setPendingLocateMemberId(memberId);
    navigateTo("tree-view");
  };

  // Cross-view "show on map" (#554): when a focus request carries a member
  // (from a member sheet location field, or a timeline event's first linked
  // member), select them on the map too so their life path/marker context
  // shows up alongside the pan. The location pan/popup itself is handled by
  // `MapFocus` below, keyed off the same `pendingMapFocus`. `prevMemberRef` is
  // updated in lockstep so the "auto-fit when the member filter changes"
  // effect below doesn't see this as a user-driven filter change and bump
  // `fitSignal` — that would re-fit to the member's full bounds and yank the
  // view away from the specific location we just panned/zoomed to.
  useEffect(() => {
    if (pendingMapFocus?.memberId) {
      prevMemberRef.current = pendingMapFocus.memberId;
      setSelectedMemberId(pendingMapFocus.memberId);
    }
  }, [pendingMapFocus]);

  // Family moves compare birthplaces, whether or not those have markers.
  const birthplacesNeeded =
    showMoves || visibleLocationTypeSet.has("birthplace");

  // Gather visible location strings from all sources for geocoding
  const allLocations = useMemo(() => {
    const locs = new Set<string>();
    for (const m of members) {
      if (birthplacesNeeded && m.birthplace) locs.add(m.birthplace);
      if (visibleLocationTypeSet.has("hometown") && m.hometown) {
        locs.add(m.hometown);
      }
      if (visibleLocationTypeSet.has("cemetery") && m.cemetery) {
        locs.add(m.cemetery);
      }
      if (visibleLocationTypeSet.has("places-lived")) {
        for (const p of m.placesLived) {
          if (p.location) locs.add(p.location);
        }
      }
    }
    if (visibleLocationTypeSet.has("event")) {
      for (const e of events) {
        if (e.location) locs.add(e.location);
      }
    }
    return [...locs];
  }, [members, events, visibleLocationTypeSet, birthplacesNeeded]);

  useEffect(() => {
    if (allLocations.length > 0) resolveLocations(allLocations);
  }, [allLocations, resolveLocations]);

  const filteredMembers = useMemo(
    () =>
      selectedMemberId === "all"
        ? members
        : members.filter((m) => m.id === selectedMemberId),
    [members, selectedMemberId],
  );

  const filteredEvents = useMemo(
    () =>
      events.filter((e) => {
        if (!e.location) return false;
        if (
          selectedMemberId !== "all" &&
          !e.linkedMemberIds.includes(selectedMemberId)
        )
          return false;
        if (dateFrom && e.date < dateFrom) return false;
        if (effectiveDateTo && e.date > effectiveDateTo) return false;
        return true;
      }),
    [events, selectedMemberId, dateFrom, effectiveDateTo],
  );

  const getMemberLabel = (m: Member) => `${m.firstName} ${m.lastName}`;

  // A single point-in-time location (birthplace dated by birth, cemetery by
  // death) is visible when its date isn't before "from" or after the effective
  // "to". Undatable points (empty/null) can't be placed in time, so they always
  // show — the date filters only ever hide things we can actually date.
  const isPointDateVisible = useCallback(
    (date: string | null | undefined) => {
      if (!date) return true;
      if (dateFrom && date < dateFrom) return false;
      if (effectiveDateTo && date > effectiveDateTo) return false;
      return true;
    },
    [dateFrom, effectiveDateTo],
  );

  const locationGroups = useMemo((): LocationGroup[] => {
    const byCoord = new Map<string, LocationGroup>();

    const add = (location: string, item: LocationItem) => {
      if (!visibleLocationTypeSet.has(item.type)) return;
      const coord = coords.get(location);
      if (!coord?.resolved || coord.lat === null || coord.lon === null) return;
      const key = `${coord.lat.toFixed(5)},${coord.lon.toFixed(5)}`;
      if (!byCoord.has(key)) {
        byCoord.set(key, { location, coord, items: [], types: [] });
      }
      const group = byCoord.get(key)!;
      group.items.push(item);
      if (!group.types.includes(item.type)) group.types.push(item.type);
    };

    for (const m of filteredMembers) {
      const name = getMemberLabel(m);
      // Birthplace is dated by birth, cemetery by death; hometown has no
      // natural date so it ignores the date filters entirely.
      if (m.birthplace && isPointDateVisible(m.date.birth)) {
        add(m.birthplace, {
          type: "birthplace",
          memberId: m.id,
          memberName: name,
          date: m.date.birth || undefined,
        });
      }
      if (m.hometown) {
        add(m.hometown, {
          type: "hometown",
          memberId: m.id,
          memberName: name,
        });
      }
      if (m.cemetery && isPointDateVisible(m.date.death)) {
        add(m.cemetery, {
          type: "cemetery",
          memberId: m.id,
          memberName: name,
          date: m.date.death || undefined,
        });
      }
      for (const p of m.placesLived) {
        if (!p.location) continue;
        // Same overlap check as the event date filter: plain string
        // comparison over possibly-partial ISO dates; open-ended sides
        // (null from/to) are unbounded.
        if (effectiveDateTo && p.from && p.from > effectiveDateTo) continue;
        if (dateFrom && p.to && p.to < dateFrom) continue;
        add(p.location, {
          type: "places-lived",
          memberId: m.id,
          memberName: name,
          dateFrom: p.from,
          dateTo: p.to,
        });
      }
    }

    for (const e of filteredEvents) {
      if (!e.location) continue;
      const linkedMembers: LinkedMember[] = e.linkedMemberIds
        .map((id) => {
          const m = members.find((x) => x.id === id);
          return m ? { id: m.id, name: getMemberLabel(m) } : null;
        })
        .filter((m): m is LinkedMember => m !== null);
      add(e.location, {
        type: "event",
        linkedMembers,
        eventType: e.eventType,
        date: e.date,
        description: e.description,
      });
    }

    return [...byCoord.values()];
  }, [
    filteredMembers,
    filteredEvents,
    coords,
    members,
    visibleLocationTypeSet,
    dateFrom,
    effectiveDateTo,
    isPointDateVisible,
  ]);

  // Auto-fit when the member filter changes so the new selection is centered.
  // Skipped while a cross-view "show on map" request (#554) is pending: that
  // flow selects a member as a side effect (so their life path/marker shows
  // up), but `MapFocus` already owns the viewport for that one specific
  // location — a bump here would re-fit to the member's *entire* bounds and
  // yank the view away right after `MapFocus` zoomed in.
  useEffect(() => {
    if (pendingMapFocus) return;
    if (prevMemberRef.current !== selectedMemberId) {
      prevMemberRef.current = selectedMemberId;
      if (locationGroups.length > 0) setFitSignal((s) => s + 1);
    }
  }, [selectedMemberId, locationGroups.length, pendingMapFocus]);

  // Life path (#552): for a single selected member, a chronological line
  // through birthplace -> places lived (sorted by "from", undated ones last)
  // -> cemetery. Hometown is deliberately excluded — it isn't time-ordered.
  // Only the currently-visible location types and geocoded points count, and
  // consecutive duplicate coordinates are collapsed so a birthplace that
  // matches the first residence doesn't create a zero-length segment.
  const lifePathPoints = useMemo((): [number, number][] => {
    if (selectedMemberId === "all") return [];
    const member = members.find((m) => m.id === selectedMemberId);
    if (!member) return [];

    const resolve = (
      loc: string | null | undefined,
    ): [number, number] | null => {
      if (!loc) return null;
      const c = coords.get(loc);
      if (!c?.resolved || c.lat === null || c.lon === null) return null;
      return [c.lat, c.lon];
    };

    const ordered: [number, number][] = [];

    if (
      visibleLocationTypeSet.has("birthplace") &&
      isPointDateVisible(member.date.birth)
    ) {
      const p = resolve(member.birthplace);
      if (p) ordered.push(p);
    }

    if (visibleLocationTypeSet.has("places-lived")) {
      const dated = member.placesLived.filter((p) => p.from);
      const undated = member.placesLived.filter((p) => !p.from);
      dated.sort((a, b) =>
        a.from! < b.from! ? -1 : a.from! > b.from! ? 1 : 0,
      );
      for (const p of [...dated, ...undated]) {
        if (effectiveDateTo && p.from && p.from > effectiveDateTo) continue;
        if (dateFrom && p.to && p.to < dateFrom) continue;
        const point = resolve(p.location);
        if (point) ordered.push(point);
      }
    }

    if (
      visibleLocationTypeSet.has("cemetery") &&
      isPointDateVisible(member.date.death)
    ) {
      const p = resolve(member.cemetery);
      if (p) ordered.push(p);
    }

    // Dedupe consecutive identical coordinates (5-decimal precision, matching
    // the marker-grouping key elsewhere in this file).
    const deduped: [number, number][] = [];
    for (const point of ordered) {
      const prev = deduped[deduped.length - 1];
      if (
        prev &&
        prev[0].toFixed(5) === point[0].toFixed(5) &&
        prev[1].toFixed(5) === point[1].toFixed(5)
      ) {
        continue;
      }
      deduped.push(point);
    }

    return deduped;
  }, [
    selectedMemberId,
    members,
    coords,
    visibleLocationTypeSet,
    dateFrom,
    effectiveDateTo,
    isPointDateVisible,
  ]);

  // Family moves: arcs from parents' birthplaces to their children's, growing
  // with the time slider. With a person selected, only their direct line.
  const moves = useMemo(() => {
    if (!showMoves) return null;
    const locate = (location: string): Coordinate | null => {
      const c = coords.get(location);
      if (!c?.resolved || c.lat === null || c.lon === null) return null;
      return { lat: c.lat, lon: c.lon };
    };
    const line =
      selectedMemberId === "all" ? null : lineageOf(members, selectedMemberId);
    return familyMoves(
      line ? members.filter((m) => line.has(m.id)) : members,
      locate,
      (child) => isPointDateVisible(child.date.birth),
    );
  }, [showMoves, selectedMemberId, members, coords, isPointDateVisible]);
  const movesSince = moves
    ? highlightedSince(moves, getYear(effectiveDateTo) ?? maxYear)
    : null;
  const movePlaces = useMemo(
    () => moves?.moves.flatMap(({ from, to }) => [from, to]) ?? [],
    [moves],
  );
  // A move may start outside the selected person's records or the date
  // filter. Label that endpoint too, without duplicating an existing pin.
  const unmarkedPlaces = useMemo(() => {
    const key = (lat: number, lon: number) =>
      lat.toFixed(5) + "," + lon.toFixed(5);
    const known = new Set(
      locationGroups.map(({ coord }) => key(coord.lat!, coord.lon!)),
    );
    return movePlaces.filter(({ lat, lon }) => {
      const id = key(lat, lon);
      if (known.has(id)) return false;
      known.add(id);
      return true;
    });
  }, [locationGroups, movePlaces]);
  const mapEmpty = locationGroups.length === 0 && movePlaces.length === 0;

  const toggleMoves = (show: boolean) => {
    setShowMoves(show);
    // Bring both ends of every arc into view.
    if (show) setFitSignal((s) => s + 1);
  };

  // Leaflet renders the polyline into an SVG overlay, where a raw
  // `var(--token)` string is not guaranteed to resolve as a `stroke` value.
  // Resolve an existing map accent token to a concrete color string once.
  const [lifePathColor, setLifePathColor] = useState<string>("#8b5cf6");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-map-places-lived")
      .trim();
    if (value) setLifePathColor(value);
  }, []);

  const unmappedCount = useMemo(
    () =>
      allLocations.filter((loc) => coords.get(loc)?.resolved === false).length,
    [allLocations, coords],
  );

  // For every location that failed to geocode, collect where it's used
  // (which members/fields, which events) so the unresolved-locations popover
  // can show something actionable instead of a bare string. Walks the same
  // sources/visibility rules as `allLocations`, but keyed by location so each
  // failed string lists every place it appears.
  const unresolvedLocations = useMemo((): UnresolvedLocation[] => {
    const failed = new Set(
      allLocations.filter((loc) => coords.get(loc)?.resolved === false),
    );
    if (failed.size === 0) return [];

    const byLocation = new Map<string, UnresolvedUsage[]>();
    const addUsage = (location: string, usage: UnresolvedUsage) => {
      if (!failed.has(location)) return;
      if (!byLocation.has(location)) byLocation.set(location, []);
      byLocation.get(location)!.push(usage);
    };

    for (const m of members) {
      const name = getMemberLabel(m);
      if (birthplacesNeeded && m.birthplace) {
        addUsage(m.birthplace, {
          kind: "member",
          fieldLabelKey: "legend-birthplace",
          label: name,
          date: m.date.birth,
          memberId: m.id,
        });
      }
      if (visibleLocationTypeSet.has("hometown") && m.hometown) {
        addUsage(m.hometown, {
          kind: "member",
          fieldLabelKey: "legend-hometown",
          label: name,
          memberId: m.id,
        });
      }
      if (visibleLocationTypeSet.has("cemetery") && m.cemetery) {
        addUsage(m.cemetery, {
          kind: "member",
          fieldLabelKey: "legend-cemetery",
          label: name,
          date: m.date.death,
          memberId: m.id,
        });
      }
      if (visibleLocationTypeSet.has("places-lived")) {
        for (const p of m.placesLived) {
          if (!p.location) continue;
          addUsage(p.location, {
            kind: "member",
            fieldLabelKey: "legend-places-lived",
            label: name,
            memberId: m.id,
          });
        }
      }
    }

    if (visibleLocationTypeSet.has("event")) {
      for (const e of events) {
        if (!e.location) continue;
        addUsage(e.location, {
          kind: "event",
          fieldLabelKey: "legend-event",
          label: getEventTypeLabel(e.eventType, i18n.t),
          date: e.date,
        });
      }
    }

    return [...byLocation.entries()].map(([location, usages]) => ({
      location,
      usages,
    }));
  }, [
    allLocations,
    coords,
    members,
    events,
    visibleLocationTypeSet,
    birthplacesNeeded,
    i18n.t,
  ]);

  const noLocationTypesVisible = visibleLocationTypes.length === 0;

  // Events load deferred and unknown locations are geocoded sequentially on
  // the server (>1s each) — show a loading state instead of the empty state
  // until both have settled.
  const loading = !eventsInitialized || geocodePending;

  const setMapFocus = useNavigationStore.getState().setMapFocus;

  // Per-place type counts for the Places panel ("4 born · 5 grew up").
  const placeRows = useMemo(() => {
    const query = placeQuery.trim().toLowerCase();
    return locationGroups
      .map((group) => {
        const counts = new Map<LocationType, number>();
        for (const item of group.items)
          counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
        return {
          group,
          name: group.location,
          counts: TYPE_PRIORITY.filter((type) => counts.has(type)).map(
            (type) => ({ type, n: counts.get(type)! }),
          ),
        };
      })
      .filter((row) => !query || row.name.toLowerCase().includes(query))
      .sort(
        (a, b) =>
          b.group.items.length - a.group.items.length ||
          a.name.localeCompare(b.name),
      );
  }, [locationGroups, placeQuery]);

  const datesActive = dateFrom !== null || dateTo !== null;

  return (
    <ViewLayout
      title={t("title")}
      subtitle={
        locationGroups.length > 0
          ? minYear !== null
            ? t("subtitle", { count: locationGroups.length, from: minYear })
            : t("subtitle-places", { count: locationGroups.length })
          : undefined
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <MemberPicker
              members={members}
              value={selectedMemberId === "all" ? null : selectedMemberId}
              onChange={(id) => setSelectedMemberId(id ?? "all")}
              placeholder={t("all-members")}
              noResultsText={t("no-member")}
              icon={<UserRound className="size-4 text-muted-foreground" />}
            />
          </div>
          <Separator
            orientation="vertical"
            className="mx-1 hidden data-[orientation=vertical]:h-5 sm:block"
          />
          <ToggleGroup
            type="multiple"
            variant="filter"
            size="sm"
            spacing={2}
            value={visibleLocationTypes}
            onValueChange={(v) => setVisibleLocationTypes(v as LocationType[])}
            aria-label={t("filter-location-types")}
            className="flex-wrap"
          >
            {TYPE_PRIORITY.map((type) => (
              <ToggleGroupItem key={type} value={type}>
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ backgroundColor: LOCATION_COLORS[type] }}
                />
                {t(`legend-${type}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant={datesActive ? "secondary" : "outline"} size="sm">
                <CalendarRange />
                {datesActive
                  ? [
                      dateFrom ? formatDate(dateFrom) : "…",
                      dateTo ? formatDate(dateTo) : "…",
                    ].join(" – ")
                  : t("dates")}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-3" align="start">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  {t("date-from")}
                </Label>
                <PartialDatePicker
                  value={dateFrom}
                  onChange={setDateFrom}
                  placeholder={t("date-from")}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  {t("date-to")}
                </Label>
                <PartialDatePicker
                  value={dateTo}
                  onChange={setDateTo}
                  placeholder={t("date-to")}
                />
              </div>
            </PopoverContent>
          </Popover>
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X />
              {t("clear-filters")}
            </Button>
          )}
          <div className="hidden flex-1 lg:block" />
          {selectedMemberId !== "all" && (
            <label className="flex shrink-0 items-center gap-2">
              <Switch
                checked={showLifePath}
                onCheckedChange={setShowLifePath}
                aria-label={t("show-life-path")}
              />
              <span className="text-sm text-muted-foreground">
                {t("show-life-path")}
              </span>
            </label>
          )}
          <label className="flex shrink-0 items-center gap-2">
            <Switch
              checked={showMoves}
              onCheckedChange={toggleMoves}
              aria-label={t("show-moves")}
            />
            <span className="text-sm text-muted-foreground">
              {t("show-moves")}
            </span>
          </label>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 gap-4">
        <div className="ft-family-map relative flex min-h-[320px] min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs">
          {mapEmpty && loading && !noLocationTypesVisible ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
              <Spinner className="size-6 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {t("resolving-locations")}
              </p>
            </div>
          ) : mapEmpty ? (
            <Empty className="min-h-0 flex-1">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MapPin />
                </EmptyMedia>
                <EmptyTitle>
                  {noLocationTypesVisible
                    ? t("no-location-types-visible")
                    : t("no-mappable-events")}
                </EmptyTitle>
                {noLocationTypesVisible ? (
                  <EmptyDescription>
                    {t("enable-location-type-hint")}
                  </EmptyDescription>
                ) : (
                  unmappedCount === 0 && (
                    <EmptyDescription>
                      {t("add-location-hint")}
                    </EmptyDescription>
                  )
                )}
              </EmptyHeader>
            </Empty>
          ) : (
            // position+zIndex creates a stacking context so Leaflet's internal
            // z-indices don't escape and cover Radix UI portals.
            <div className="relative z-0 min-h-0 flex-1">
              <MapContainer
                center={[20, 0]}
                maxZoom={18}
                zoomSnap={0.25}
                zoom={2}
                style={{ height: "100%", width: "100%" }}
                scrollWheelZoom
              >
                <MapBackdrop t={t} german={i18n.language.startsWith("de")} />
                <FitBounds
                  groups={locationGroups}
                  morePoints={movePlaces}
                  fitSignal={fitSignal}
                  suppress={pendingMapFocus !== null}
                />
                <MapFocus
                  focus={pendingMapFocus}
                  groups={locationGroups}
                  coords={coords}
                  markerRefs={markerRefsRef.current}
                  onConsumed={clearMapFocus}
                />
                {showLifePath &&
                  selectedMemberId !== "all" &&
                  lifePathPoints.length >= 2 && (
                    <Polyline
                      positions={lifePathPoints}
                      pathOptions={{
                        color: lifePathColor,
                        weight: 3,
                        opacity: 0.7,
                        dashArray: "6 6",
                      }}
                    />
                  )}
                {moves && (
                  <FamilyMovesLayer
                    moves={moves}
                    since={movesSince}
                    t={t}
                    onShowMember={showMemberInTree}
                  />
                )}
                <MarkerClusterGroup
                  showCoverageOnHover={false}
                  spiderfyOnMaxZoom
                  maxClusterRadius={clusterRadius}
                  iconCreateFunction={createClusterIcon}
                >
                  {unmarkedPlaces.map(({ name, lat, lon }) => (
                    <Marker
                      key={lat + "," + lon}
                      position={[lat, lon]}
                      interactive={false}
                      keyboard={false}
                      icon={createGroupIcon(
                        ["birthplace"],
                        1,
                        name,
                        name,
                        true,
                      )}
                    />
                  ))}
                  {locationGroups.map((group) => {
                    // Group items by location type (birthplace/hometown/etc.)
                    // in TYPE_PRIORITY order, so the popup shows one header per
                    // type present instead of an insertion-order list
                    // interleaving types.
                    const itemsByType = new Map<LocationType, LocationItem[]>();
                    for (const item of group.items) {
                      if (!itemsByType.has(item.type))
                        itemsByType.set(item.type, []);
                      itemsByType.get(item.type)!.push(item);
                    }
                    const presentTypes = TYPE_PRIORITY.filter((type) =>
                      itemsByType.has(type),
                    );

                    // Same key format as `locationGroups`' `byCoord` map, so
                    // `MapFocus` can look up this exact marker instance by
                    // coordinate to open its popup after panning to it.
                    const coordKey = `${group.coord.lat!.toFixed(5)},${group.coord.lon!.toFixed(5)}`;

                    return (
                      <Marker
                        key={`${group.coord.lat},${group.coord.lon}`}
                        position={[group.coord.lat!, group.coord.lon!]}
                        title={group.location}
                        icon={createGroupIcon(
                          group.types,
                          group.items.length,
                          // count first so the i18n checker sees the `count:`
                          // param and treats this as a pluralized key (_one/_other).
                          t("marker-aria-label", {
                            count: group.items.length,
                            location: group.coord.displayName || group.location,
                          }),
                          group.location,
                          showMoves,
                        )}
                        ref={(marker) => {
                          if (marker)
                            markerRefsRef.current.set(coordKey, marker);
                          else markerRefsRef.current.delete(coordKey);
                        }}
                      >
                        <Popup maxWidth={300} maxHeight={280}>
                          <div className="space-y-2 text-sm">
                            {group.coord.displayName && (
                              <p className="text-xs text-muted-foreground font-medium pb-1 border-b">
                                {group.coord.displayName}
                              </p>
                            )}
                            {presentTypes.map((type) => (
                              <div key={type} className="space-y-1">
                                <div className="flex items-center gap-1.5 font-medium">
                                  <span
                                    style={{
                                      display: "inline-block",
                                      width: 8,
                                      height: 8,
                                      borderRadius: "50%",
                                      border: `2px solid ${LOCATION_COLORS[type]}`,
                                      background: "transparent",
                                      flexShrink: 0,
                                    }}
                                  />
                                  {t(`legend-${type}`)}
                                </div>
                                <div className="space-y-1 ml-4">
                                  {itemsByType
                                    .get(type)!
                                    .map((item, i) =>
                                      item.type === "event" ? (
                                        <EventPopupItem
                                          key={i}
                                          item={item}
                                          t={t}
                                          i18nT={i18n.t}
                                          onShowMember={showMemberInTree}
                                        />
                                      ) : (
                                        <MemberPopupItem
                                          key={i}
                                          item={item}
                                          t={t}
                                          onShowMember={showMemberInTree}
                                        />
                                      ),
                                    )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </Popup>
                      </Marker>
                    );
                  })}
                </MarkerClusterGroup>
              </MapContainer>
              <Button
                variant="outline"
                size="icon"
                className="ft-map-buttons absolute top-3 right-3 z-[500] bg-card! hover:bg-accent! shadow-sm"
                disabled={mapEmpty}
                onClick={() => setFitSignal((s) => s + 1)}
                aria-label={t("fit-to-markers")}
                title={t("fit-to-markers")}
              >
                <LocateFixed />
              </Button>
            </div>
          )}
          {moves && !mapEmpty && (
            <FamilyMovesLegend moves={moves} since={movesSince} t={t} />
          )}
          {/* Keep playback mounted even when sliding back empties the map. */}
          {timeSliderAvailable && asOfYear !== null && (
            <div className="flex shrink-0 items-center gap-3 border-t bg-card px-3 py-2.5">
              <Button
                size="icon-sm"
                className="shrink-0"
                onClick={togglePlay}
                aria-label={
                  isPlaying ? t("time-slider-pause") : t("time-slider-play")
                }
                title={
                  isPlaying ? t("time-slider-pause") : t("time-slider-play")
                }
              >
                {isPlaying ? <Pause /> : <Play />}
              </Button>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {minYear}
              </span>
              <input
                type="range"
                min={minYear!}
                max={maxYear!}
                step={1}
                value={asOfYear}
                onChange={(e) => {
                  setSliderTouched(true);
                  setAsOfYear(Number(e.target.value));
                }}
                aria-label={t("as-of-year", { year: asOfYear })}
                className="min-w-0 flex-1 accent-primary"
              />
              <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">
                {t("as-of-year", { year: asOfYear })}
              </span>
            </div>
          )}
        </div>

        <aside
          aria-label={t("places-title")}
          className="hidden w-72 shrink-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs lg:flex"
        >
          <div className="space-y-3 border-b p-4">
            <h2 className="text-[15px] font-bold">{t("places-title")}</h2>
            <SearchInput
              size="sm"
              placeholder={t("places-filter")}
              value={placeQuery}
              onChange={(e) => setPlaceQuery(e.target.value)}
              onClear={() => setPlaceQuery("")}
            />
          </div>
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto px-2">
            {placeRows.map((row) => (
              <li key={row.group.location}>
                <button
                  type="button"
                  className="flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => setMapFocus({ location: row.group.location })}
                >
                  <span className="mt-1">
                    <TypeSwatch types={row.group.types} size={12} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {row.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.counts
                        .map(({ type, n }) =>
                          t(`place-count-${type}`, { count: n }),
                        )
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {row.group.items.length}
                  </span>
                </button>
              </li>
            ))}
            {placeRows.length === 0 && (
              <li className="px-2 py-6 text-center text-sm text-muted-foreground">
                {t("places-empty")}
              </li>
            )}
          </ul>
          {geocodePending && locationGroups.length > 0 && (
            <p className="flex items-center gap-2 border-t px-4 py-2.5 text-sm text-muted-foreground">
              <Spinner />
              {t("resolving-locations")}
            </p>
          )}
        </aside>
      </div>

      {!loading && unmappedCount > 0 && (
        <UnresolvedLocationsPopover
          unresolvedLocations={unresolvedLocations}
          t={t}
          i18nT={i18n.t}
          onShowMember={showMemberInTree}
          onRetry={(location) => retryLocations([location])}
          searchLocations={searchLocations}
          overrideLocation={overrideLocation}
        />
      )}
    </ViewLayout>
  );
};
