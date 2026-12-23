import L from "leaflet";
import type { Atlas } from "./atlas";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function fits(box: Box, blocked: Box[], width: number, height: number) {
  const { x, y, w, h } = box;
  return (
    x >= 4 &&
    y >= 4 &&
    x + w <= width - 4 &&
    y + h <= height - 4 &&
    !blocked.some(
      (b) =>
        x < b.x + b.w + 3 &&
        x + w + 3 > b.x &&
        y < b.y + b.h + 2 &&
        y + h + 2 > b.y,
    )
  );
}

// Keep the name close to its pin. Leave it off when none of the positions
// is free. The full name remains available on the pin and in Places.
export function labelBox(
  pin: Box,
  w: number,
  h: number,
  blocked: Box[],
  width: number,
  height: number,
  arrows: Box[] = [],
) {
  const cx = pin.x + pin.w / 2,
    cy = pin.y + pin.h / 2;
  let fallback: Box | undefined;
  for (const [x, y] of [
    [pin.x + pin.w + 5, cy - h / 2],
    [pin.x - w - 5, cy - h / 2],
    [cx - w / 2, pin.y - h - 4],
    [cx - w / 2, pin.y + pin.h + 4],
    [pin.x + pin.w + 3, pin.y - h],
    [pin.x - w - 3, pin.y - h],
    [pin.x + pin.w + 3, pin.y + pin.h],
    [pin.x - w - 3, pin.y + pin.h],
  ]) {
    const box = { x: Math.round(x), y: Math.round(y), w, h };
    if (!fits(box, blocked, width, height)) continue;
    if (fits(box, arrows, width, height)) return box;
    fallback ??= box;
  }
  return fallback;
}

// Work with the icons Leaflet actually displays, including clusters and
// expanded clusters. Read dimensions together before writing positions.
export function layoutLabels(
  map: L.Map,
  countries: HTMLElement,
  atlas: Atlas | null,
  german: boolean,
) {
  const root = map.getContainer();
  const { left, top, width, height } = root.getBoundingClientRect();
  const bounds = (el: Element): Box => {
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left - left,
      y: rect.top - top,
      w: rect.width,
      h: rect.height,
    };
  };
  const blocked = Array.from(
    root.parentElement!.querySelectorAll(
      ".leaflet-control,.ft-map-buttons,.ft-map-cluster",
    ),
    bounds,
  );
  const arrows = Array.from(root.querySelectorAll(".ft-map-arrow"), bounds);
  const pins = Array.from(
    map.getPane("markerPane")!.querySelectorAll<HTMLElement>(".ft-map-pin"),
    (pin) => {
      const label = pin.querySelector<HTMLElement>(".ft-map-label")!;
      return {
        pin: bounds(pin),
        label,
        w: label.offsetWidth,
        h: label.offsetHeight,
      };
    },
  ).sort((a, b) => b.pin.w - a.pin.w);
  for (const { pin } of pins) blocked.push(pin);
  for (const { pin, label, w, h } of pins) {
    const box = labelBox(pin, w, h, blocked, width, height, arrows);
    label.style.visibility = box ? "visible" : "hidden";
    if (!box) continue;
    label.style.left = box.x - pin.x + "px";
    label.style.top = box.y - pin.y + "px";
    blocked.push(box);
  }

  countries.replaceChildren();
  if (!atlas) return;
  const zoom = map.getZoom();
  const scale = map.options.crs!.scale(zoom) / atlas.world;
  const origin = map
    .containerPointToLayerPoint([0, 0])
    .add(map.getPixelOrigin());
  const labels: { point: L.Point; label: HTMLElement; river?: string }[] = [];
  function addName([x, y]: [number, number], text: string, angle?: number) {
    const point = L.point(x * scale, y * scale).subtract(origin);
    if (point.x < 0 || point.y < 0 || point.x > width || point.y > height)
      return;
    const label = document.createElement("span");
    label.textContent = text;
    if (angle !== undefined) {
      label.className = "ft-river-name";
      label.style.rotate = angle + "deg";
      const theta = (angle * Math.PI) / 180;
      point.x += Math.sin(theta) * 11;
      point.y -= Math.cos(theta) * 11;
    }
    countries.append(label);
    labels.push({
      point,
      label,
      river: angle !== undefined ? text : undefined,
    });
  }

  // Family places have priority over geography, even the smallest dots.
  for (const [position, minZoom, en, de] of atlas.names) {
    if (zoom >= minZoom + 0.5) addName(position, german ? de || en : en);
  }
  if (zoom >= 5.5) {
    for (const [position, angle, name] of atlas.waterways) {
      addName(
        position,
        german ? (germanRivers.get(name) ?? name) : name,
        angle,
      );
    }
  }

  const rivers = new Set<string>();
  const sizes = labels.map(({ label }) => ({
    bounds: label.getBoundingClientRect(),
    width: label.offsetWidth,
    height: label.offsetHeight,
  }));
  labels.forEach(({ label, point, river }, i) => {
    const {
      bounds: { width: w, height: h },
      width: lw,
      height: lh,
    } = sizes[i];
    const box = { x: point.x - w / 2, y: point.y - h / 2, w, h };
    if ((river && rivers.has(river)) || !fits(box, blocked, width, height))
      return label.remove();
    const origin = map
      .containerPointToLayerPoint([point.x - lw / 2, point.y - lh / 2])
      .round();
    label.style.left = origin.x + "px";
    label.style.top = origin.y + "px";
    if (river) rivers.add(river);
    blocked.push(box);
  });
}

// Unlike countries, Natural Earth's river centerlines only supply English
// names. Use familiar German names for the main rivers in Central Europe.
const germanRivers = new Map([
  ["Danube", "Donau"],
  ["Rhine", "Rhein"],
  ["Vistula", "Weichsel"],
  ["Meuse", "Maas"],
  ["Moselle", "Mosel"],
  ["Tisza", "Theiß"],
  ["Drava", "Drau"],
  ["Sava", "Save"],
  ["Vltava", "Moldau"],
]);
