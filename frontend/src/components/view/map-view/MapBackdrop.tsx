import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "next-themes";
import { Layers } from "lucide-react";
import { TileLayer, useMap, useMapEvent } from "react-leaflet";
import type { Translate } from "@/i18n/types";
import { Button } from "@/components/ui/button";
import { AtlasGrid, ATLAS_MAX_ZOOM, loadAtlas, type Atlas } from "./atlas";
import { layoutLabels } from "./mapLabels";

export function MapBackdrop({ t, german }: { t: Translate; german: boolean }) {
  const map = useMap();
  const { resolvedTheme, forcedTheme } = useTheme();
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [failed, setFailed] = useState(false);
  const [streets, setStreets] = useState(false);
  const [close, setClose] = useState(() => map.getZoom() > ATLAS_MAX_ZOOM);
  useMapEvent("zoomend", () => setClose(map.getZoom() > ATLAS_MAX_ZOOM));
  const detail = streets || close || failed;
  const borderNote = t("atlas-borders");

  useEffect(() => {
    let mounted = true;
    loadAtlas().then(
      (data) => {
        if (mounted) setAtlas(data);
      },
      () => {
        if (mounted) setFailed(true);
      },
    );
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!atlas || detail) return;
    const layer = new AtlasGrid(
      atlas,
      (forcedTheme ?? resolvedTheme) === "dark",
      borderNote,
    ).addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, detail, atlas, resolvedTheme, forcedTheme, borderNote]);

  useEffect(() => {
    const countries = document.createElement("div");
    countries.className = "ft-country-names leaflet-zoom-hide";
    countries.setAttribute("aria-hidden", "true");
    map.getPane("overlayPane")!.prepend(countries);
    let frame = 0;
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        layoutLabels(map, countries, detail ? null : atlas, german);
      });
    }
    // MarkerCluster can replace icons after zoomend. Also observe divIcon
    // replacements when a filter or the time slider changes a place count.
    const resizes = new ResizeObserver(() => map.invalidateSize());
    resizes.observe(map.getContainer());
    const observer = new MutationObserver(schedule);
    observer.observe(map.getPane("markerPane")!, {
      childList: true,
      subtree: true,
    });
    map.on("moveend zoomend resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      map.off("moveend zoomend resize", schedule);
      observer.disconnect();
      resizes.disconnect();
      countries.remove();
    };
  }, [map, detail, atlas, german]);

  const container = map.getContainer().parentElement;
  return (
    <>
      {detail && (
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          detectRetina
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
      )}
      {!failed &&
        container &&
        createPortal(
          <div className="ft-map-buttons absolute right-14 top-3 z-[500]">
            <Button
              size="sm"
              variant="outline"
              className="h-9 bg-card! hover:bg-accent! shadow-sm"
              onClick={() => {
                if (close) map.setZoom(ATLAS_MAX_ZOOM);
                setStreets(!detail);
              }}
            >
              <Layers />
              {detail ? t("show-atlas") : t("show-streets")}
            </Button>
          </div>,
          container,
        )}
    </>
  );
}
