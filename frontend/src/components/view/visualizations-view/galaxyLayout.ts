import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type {
  Branch,
  Branches,
  FamilyGraph,
  GraphPerson,
} from "@/lib/family-graph/familyGraph";

export interface GalaxyStar extends SimulationNodeDatum {
  id: string;
  person: GraphPerson;
  branch: Branch;
  radius: number;
  x: number;
  y: number;
}

export interface GalaxyLink extends SimulationLinkDatum<GalaxyStar> {
  source: GalaxyStar;
  target: GalaxyStar;
  couple: boolean;
  /** Year the link came to be; `null` when it can't be dated. */
  year: number | null;
}

export interface Galaxy {
  stars: GalaxyStar[];
  links: GalaxyLink[];
}

/** People as stars, sized by their number of children, linked by family. */
export function buildGalaxy(graph: FamilyGraph, branches: Branches): Galaxy {
  const stars = [...graph.people.values()].map((person): GalaxyStar => ({
    id: person.id,
    person,
    branch: branches.branchOf(person.id),
    radius: 4 + Math.min(5, person.children.length) * 1.7,
    x: 0,
    y: 0,
  }));
  const starOf = new Map(stars.map((star) => [star.id, star]));
  const links: GalaxyLink[] = [];
  for (const { partners, children, start } of graph.families.values()) {
    const [first, second] = partners.map((id) => starOf.get(id)!);
    if (second) {
      links.push({ source: first, target: second, couple: true, year: start });
    }
    for (const id of children) {
      const target = starOf.get(id)!;
      const year = target.person.birth;
      links.push({ source: first, target, couple: false, year });
      if (second) links.push({ source: second, target, couple: false, year });
    }
  }
  return { stars, links };
}

// Where each side of the family is pulled to, as a share of the panel.
const CORNERS: Record<Branch, [number, number]> = {
  a: [0.27, 0.28],
  b: [0.3, 0.74],
  c: [0.72, 0.26],
  d: [0.75, 0.74],
  joined: [0.5, 0.5],
};

/** Large families settle on screen instead of holding up the first paint. */
const MAX_WARMUP_MS = 250;
const WARMUP_TICKS = 320;

/** Spreads the stars out and leaves the simulation ready for dragging. */
export function settleGalaxy(
  { stars, links }: Galaxy,
  width: number,
  height: number,
): { simulation: Simulation<GalaxyStar, undefined>; scale: number } {
  // Drawn for about a hundred people; larger families get a finer scale.
  const crowding = Math.max(1, Math.sqrt(stars.length / 140));
  const scale = Math.min(1.15, width / 1150, height / 620) / crowding;
  const at = (star: GalaxyStar): [number, number] => {
    const [cx, cy] = CORNERS[star.branch];
    return [cx * width, cy * height];
  };
  stars.forEach((star, i) => {
    const [cx, cy] = at(star);
    star.x = cx + (i % 7) * 4;
    star.y = cy + (i % 5) * 4;
  });
  const simulation = forceSimulation(stars)
    .force(
      "links",
      forceLink<GalaxyStar, GalaxyLink>(links)
        .distance((link) => (link.couple ? 20 : 36) * scale)
        .strength(0.55),
    )
    .force(
      "charge",
      forceManyBody()
        .strength(-75 * scale)
        .distanceMax(260 * scale),
    )
    .force(
      "collide",
      forceCollide<GalaxyStar>((star) => star.radius * scale + 3),
    )
    .force("x", forceX<GalaxyStar>((star) => at(star)[0]).strength(0.06))
    .force("y", forceY<GalaxyStar>((star) => at(star)[1]).strength(0.11))
    .stop();
  const started = performance.now();
  for (let i = 0; i < WARMUP_TICKS; i++) {
    simulation.tick();
    if (performance.now() - started > MAX_WARMUP_MS) break;
  }
  return { simulation, scale };
}
