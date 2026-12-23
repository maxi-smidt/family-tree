import type { GalaxyStar } from "./galaxyLayout";

type Box = { x: number; y: number; w: number; h: number };

/** Try each side of the star in turn. A name must neither hide another
 * star nor collide with a higher priority label. Coordinates are centres. */
export function galaxyLabels(
  stars: GalaxyStar[],
  candidates: GalaxyStar[],
  width: number,
  height: number,
  radius: (star: GalaxyStar) => number,
  measure: (text: string) => number,
) {
  const boxes: Box[] = stars.map((star) => ({
    x: star.x,
    y: star.y,
    w: radius(star) * 2 + 3,
    h: radius(star) * 2 + 3,
  }));
  const labels = [];
  for (const star of candidates) {
    const gap = radius(star) + 6;
    const h = 17;
    for (const text of new Set([star.person.name, star.person.firstName])) {
      const w = measure(text) + 8;
      if (w >= width) continue;
      const place = [
        [0, -1],
        [0, 1],
        [1, 0],
        [-1, 0],
      ]
        .map(([dx, dy]) => ({
          x: Math.max(
            w / 2,
            Math.min(width - w / 2, star.x + dx * (gap + w / 2)),
          ),
          y: star.y + dy * (gap + h / 2),
          w,
          h,
        }))
        .find(
          ({ x, y }) =>
            y > h / 2 &&
            y < height - h / 2 &&
            !boxes.some(
              (box) =>
                Math.abs(x - box.x) * 2 < box.w + w &&
                Math.abs(y - box.y) * 2 < box.h + h,
            ),
        );
      if (!place) continue;
      labels.push({ ...place, text, star });
      boxes.push(place);
      break;
    }
  }
  return labels;
}
