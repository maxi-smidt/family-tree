import { useEffect, useState } from "react";
import { WorkspaceService } from "@/services/WorkspaceService";
import { activeTreeId } from "@/hooks/useWorkspaceStore";
import type { GeocodeCandidate } from "@/types/geocode";

export type GeocodeStatus = "idle" | "checking" | "found" | "not-found";

export interface GeocodePreview {
  status: GeocodeStatus;
  displayName: string | null;
  /** Where on the map, once found. */
  spot: GeocodeCandidate | null;
}

// Debounced geocode preview — reports whether a typed location string resolves
// to coordinates, so location inputs can show a resolution hint. Lifted from
// the event dialog so every location input behaves the same way.
export function useGeocodePreview(
  location: string | null | undefined,
  enabled = true,
): GeocodePreview {
  const [status, setStatus] = useState<GeocodeStatus>("idle");
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [spot, setSpot] = useState<GeocodeCandidate | null>(null);

  useEffect(() => {
    const loc = location?.trim();
    if (!enabled || !loc) {
      setStatus("idle");
      setDisplayName(null);
      setSpot(null);
      return;
    }
    let current = true;
    setStatus("checking");
    const timer = setTimeout(async () => {
      const workspaceId = activeTreeId();
      if (!workspaceId) return;
      try {
        const result = await WorkspaceService.geocodePreview(workspaceId, loc);
        // A slow answer must not replace the one for newer text.
        if (!current) return;
        if (result.resolved) {
          setStatus("found");
          setDisplayName(result.display_name);
          setSpot(
            result.lat !== null && result.lon !== null
              ? {
                  lat: result.lat,
                  lon: result.lon,
                  display_name: result.display_name ?? loc,
                }
              : null,
          );
        } else {
          setStatus("not-found");
          setDisplayName(null);
          setSpot(null);
        }
      } catch {
        if (current) setStatus("idle");
      }
    }, 800);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [location, enabled]);

  return { status, displayName, spot };
}
