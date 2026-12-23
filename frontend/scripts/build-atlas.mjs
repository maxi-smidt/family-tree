// Rebuild the local map with Node and mapshaper 0.6.113 on PATH.
// Run from frontend/ with: node scripts/build-atlas.mjs
// Public domain source: https://www.naturalearthdata.com/about/terms-of-use/
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_";
const temp = mkdtempSync(join(tmpdir(), "family-atlas-"));

function features(name, interval) {
  const input = join(temp, name + ".geojson");
  const output = join(temp, name + "-simple.geojson");
  execFileSync("curl", ["-fsSL", source + name + ".geojson", "-o", input]);
  // Simplify shared borders together so adjacent land polygons still match.
  execFileSync("mapshaper", [
    input,
    ...(name.startsWith("admin_1") ? ["-filter", "SCALERANK<=6"] : []),
    "-simplify",
    "dp",
    "interval=" + interval,
    "keep-shapes",
    "-o",
    output,
  ]);
  return JSON.parse(readFileSync(output, "utf8")).features;
}

// Web Mercator world pixels at zoom 10. Delta-encoded paths can be drawn
// directly by Canvas at any zoom without shipping a projection library.
const world = 256 * 2 ** 10;
function project([lon, lat]) {
  const y = Math.asinh(
    Math.tan((Math.max(-85.05113, Math.min(85.05113, lat)) * Math.PI) / 180),
  );
  return [
    Math.round((world * (lon + 180)) / 360),
    Math.round((world * (1 - y / Math.PI)) / 2),
  ];
}

function shapes(geometry, polygon) {
  if (!geometry) return [];
  const parts = geometry.type.startsWith("Multi")
    ? geometry.coordinates
    : [geometry.coordinates];
  return parts.flatMap((part) => {
    let x0 = world,
      y0 = world,
      x1 = 0,
      y1 = 0;
    let path = "";
    for (const ring of polygon ? part : [part]) {
      let x, y;
      for (const point of ring) {
        const [u, v] = project(point);
        if (u === x && v === y) continue;
        x0 = Math.min(x0, u);
        y0 = Math.min(y0, v);
        x1 = Math.max(x1, u);
        y1 = Math.max(y1, v);
        path +=
          x === undefined
            ? "M" + u + " " + v + "l"
            : u - x + " " + (v - y) + " ";
        x = u;
        y = v;
      }
      path = path.trimEnd().replace(/l$/, "");
      if (polygon) path += "Z";
    }
    if (Math.max(x1 - x0, y1 - y0) < (polygon ? 5 : 3)) return [];
    return [[[x0, y0, x1, y1], path]];
  });
}

// Combine the many short regional boundary segments into local paths,
// keeping their extent so tiles can skip distant shapes.
function groupLines(segments) {
  const groups = new Map();
  for (const [[x, y, right, bottom], path] of segments) {
    const key = [Math.floor(x / 1024), Math.floor(y / 1024)].join(",");
    if (!groups.has(key)) groups.set(key, [[x, y, right, bottom], ""]);
    const item = groups.get(key);
    const [a, b, c, d] = item[0];
    item[0] = [
      Math.min(a, x),
      Math.min(b, y),
      Math.max(c, right),
      Math.max(d, bottom),
    ];
    item[1] += path;
  }
  return [...groups.values()];
}

// Put possible names on long stretches of the principal rivers. The app
// will choose at most one visible label per river after placing the towns.
function riverLabels(geometry, p) {
  if (!geometry || p.scalerank > 5 || !p.name_en || p.featurecla !== "River")
    return [];
  const labels = [];
  for (const line of geometry.type === "MultiLineString"
    ? geometry.coordinates
    : [geometry.coordinates]) {
    const points = line.map(project);
    let start = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = points[i][0] - points[start][0],
        dy = points[i][1] - points[start][1];
      if (Math.hypot(dx, dy) < 950) continue;
      const point = points[Math.floor((start + i) / 2)];
      labels.push([
        point,
        Math.round((Math.atan(dy / dx) * 180) / Math.PI),
        p.name_en,
      ]);
      start = i;
    }
  }
  return labels;
}

function generate() {
  const land = [],
    borders = [],
    lakes = [],
    rivers = [],
    names = [],
    waterways = [];
  for (const { properties: p, geometry } of features(
    "admin_0_countries",
    1250,
  )) {
    for (const [bounds, path] of shapes(geometry, true))
      land.push([bounds, path, p.MAPCOLOR7 - 1]);
    names.push([
      project([p.LABEL_X, p.LABEL_Y]),
      p.MIN_LABEL,
      p.NAME_EN,
      p.NAME_DE,
    ]);
  }
  for (const { geometry } of features("admin_1_states_provinces_lines", 2000)) {
    borders.push(...shapes(geometry, false));
  }
  for (const { geometry, properties: p } of features(
    "rivers_lake_centerlines",
    950,
  )) {
    waterways.push(...riverLabels(geometry, p));
    for (const [bounds, path] of shapes(geometry, false))
      rivers.push([bounds, path, p.scalerank]);
  }
  for (const { geometry } of features("lakes", 1100))
    lakes.push(...shapes(geometry, true));
  names.sort((a, b) => a[1] - b[1]);
  mkdirSync("public/atlas", { recursive: true });
  writeFileSync(
    "public/atlas/world.json",
    JSON.stringify({ world, land, lakes, rivers, names, waterways }) + "\n",
  );
  writeFileSync(
    "public/atlas/regions.json",
    JSON.stringify(groupLines(borders)) + "\n",
  );
}

try {
  generate();
} finally {
  rmSync(temp, { recursive: true, force: true });
}
