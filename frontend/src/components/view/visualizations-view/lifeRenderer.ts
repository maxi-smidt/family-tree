import {
  LIFE_STEP,
  sampleStep,
  type LifeBond,
  type LifeLine,
  type LifeRole,
  type LifeStory,
  type LifeStrand,
} from "@/lib/family-graph/lifeStory";
import { WORLD_WARS } from "./worldWars";

/**
 * Draws one moment of a life story onto a canvas. Time runs upwards to the
 * "now" line, where the people present are named; everything below is what
 * already happened.
 */

export interface LifeColors {
  roles: Record<LifeRole, string>;
  text: string;
  muted: string;
  grid: string;
  card: string;
  shade: string;
}

export interface LifeView {
  width: number;
  height: number;
  /** The moment shown, as a decimal year. */
  year: number;
  /** Shows the whole life at once instead of following the moment. */
  whole: boolean;
  colors: LifeColors;
  selectedId: string | null;
  /** A line's relation to the focus person, e.g. "grandmother". */
  kinOf: (line: LifeLine) => string;
  /** What two ancestors in one strand are together, e.g. "grandparents". */
  coupleKinOf: (line: LifeLine) => string;
  warLabel: (id: (typeof WORLD_WARS)[number]["id"]) => string;
}

/** Finds the line at a point of the drawing. */
export type LifeHitTest = (x: number, y: number) => LifeLine | null;

const FONT = "'Manrope Variable', system-ui, sans-serif";
const AXIS_WIDTH = 54;
const MARGIN = 14;
/** Years over which a partner's line swings in, or a leaving one out. */
const JOIN_YEARS = 1.6;
const JOIN_DISTANCE = 24;
const HIT_DISTANCE = 14;

export function drawLife(
  context: CanvasRenderingContext2D,
  story: LifeStory,
  view: LifeView,
): LifeHitTest {
  const { width, height, year, whole, colors, selectedId } = view;
  const compact = width < 640;
  const plotWidth = width - AXIS_WIDTH - MARGIN;
  const perYear = whole
    ? Math.max(1, height - Math.min(150, height * 0.4)) /
      (story.end - story.start)
    : compact
      ? 30
      : 36;
  // Early on the moment sits low, then holds its place as time moves on.
  const bottom = height - 34 - (year - story.start) * perYear;
  const nowY = whole ? bottom : Math.max(Math.min(140, height * 0.3), bottom);
  const yOf = (at: number) => nowY + (year - at) * perYear;
  const oldest = Math.max(story.start, year - (height - nowY) / perYear);

  const winding = whole ? 1.6 : 2.9;
  const swing = whole ? 3 : 4.6;
  const strandX = (strand: LifeStrand, at: number) => {
    const position = whole
      ? (story.strands.indexOf(strand) + 0.5) / story.strands.length
      : sampleStep(strand.position, at, story.start, strand);
    // A slow sway, so parallel lives look drawn rather than ruled.
    const sway = whole ? 0 : Math.sin(at * 0.9 + strand.order * 7) * 2.5;
    return AXIS_WIDTH + position * plotWidth + sway;
  };
  const xOf = (line: LifeLine, at: number) => {
    const twist = sampleStep(line.twist, at, story.start, line);
    const offset = sampleStep(line.offset, at, story.start, line);
    const wind = Math.sin(at * winding) * swing * twist * line.side;
    let aside = 0;
    if (!line.born && line.via && line.start > story.start) {
      aside = Math.max(0, 1 - (at - line.start) / JOIN_YEARS);
    }
    if (line.ending === "left") {
      aside = Math.max(aside, 1 - (line.end - at) / JOIN_YEARS);
    }
    const away = JOIN_DISTANCE * Math.min(1, aside) ** 2 * -line.side;
    return strandX(line.strand, at) + offset + wind + away;
  };

  context.globalAlpha = 1;
  context.fillStyle = colors.card;
  context.fillRect(0, 0, width, height);
  context.lineCap = "round";
  context.lineJoin = "round";

  drawTimeAxis(context, story, view, { yOf, nowY, oldest, perYear });

  const visible = story.lines.filter(
    (line) => line.start <= year && line.end >= oldest,
  );
  const step = Math.max(LIFE_STEP / 2, 2 / perYear);
  const trace = (line: LifeLine, from: number, to: number) => {
    context.beginPath();
    for (let at = from; ; at = Math.min(to, at + step)) {
      context.lineTo(xOf(line, at), yOf(at));
      if (at >= to) break;
    }
    context.stroke();
  };
  const isFocus = (line: LifeLine) => line.person === story.focus;
  const thickness = (line: LifeLine) =>
    (isFocus(line) ? 4.5 : 3) * (whole ? 0.8 : 1);
  const highlighting = visible.some((line) => line.person.id === selectedId);
  const strength = (line: LifeLine) =>
    highlighting && line.person.id !== selectedId ? 0.25 : 1;

  // Newborns are tied to the parent they are drawn next to.
  context.setLineDash([2, 5]);
  context.lineWidth = 1.5;
  for (const line of visible) {
    if (!line.born || line.start < oldest) continue;
    const parent = visible.find(
      (other) =>
        line.person.parents.includes(other.person.id) &&
        other.start <= line.start &&
        other.end >= line.start - 1,
    );
    if (!parent) continue;
    context.strokeStyle = colors.roles[line.role];
    context.globalAlpha = 0.7 * strength(line);
    context.beginPath();
    context.moveTo(xOf(parent, line.start), yOf(line.start));
    context.lineTo(xOf(line, line.start), yOf(line.start));
    context.stroke();
  }
  context.setLineDash([]);

  // A soft glow first, then the lines themselves.
  for (const line of visible) {
    const from = Math.max(line.start, oldest);
    const to = Math.min(line.end, year);
    context.strokeStyle = colors.roles[line.role];
    context.globalAlpha = 0.14 * strength(line);
    context.lineWidth = thickness(line) + 8;
    trace(line, from, to);
    context.globalAlpha = strength(line);
    context.lineWidth = thickness(line);
    trace(line, from, to);
  }
  for (const bond of story.bonds) {
    drawCrossings(context, bond, {
      from: Math.max(bond.start, oldest),
      to: Math.min(bond.end, year),
      halfTurn: Math.PI / winding,
      trace,
      thickness,
      strength,
      colors,
    });
  }

  context.globalAlpha = 1;
  drawWarLabels(context, view, { yOf, oldest });
  drawEnds(context, story, view, { visible, xOf, yOf, oldest, strength });
  const heads = drawHeads(context, story, view, { visible, xOf, nowY });

  context.globalAlpha = 1;
  context.font = `800 13px ${FONT}`;
  context.textAlign = "right";
  context.fillStyle = colors.text;
  context.fillText(`${Math.floor(year)}`, AXIS_WIDTH - 10, nowY + 5);

  return (x, y) => {
    const head = heads.find(
      (box) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1,
    );
    if (head) {
      const row = Math.floor(((y - head.y0) / (head.y1 - head.y0)) * head.rows);
      const line = row - (head.rows - head.lines.length);
      return head.lines[Math.max(0, line)];
    }
    const at = year - (y - nowY) / perYear;
    let best: LifeLine | null = null;
    let nearest = HIT_DISTANCE;
    for (const line of visible) {
      const until = Math.min(line.end, year);
      if (at < line.start - 0.2 || at > until + 0.4) continue;
      const near = Math.max(line.start, Math.min(until, at));
      const distance = Math.abs(xOf(line, near) - x);
      if (distance < nearest) {
        best = line;
        nearest = distance;
      }
    }
    return best;
  };
}

function drawTimeAxis(
  context: CanvasRenderingContext2D,
  story: LifeStory,
  { width, height, year, whole, colors }: LifeView,
  {
    yOf,
    nowY,
    oldest,
    perYear,
  }: {
    yOf: (at: number) => number;
    nowY: number;
    oldest: number;
    perYear: number;
  },
) {
  for (const war of WORLD_WARS) {
    if (war.from >= year || war.to <= oldest) continue;
    const top = yOf(Math.min(war.to, year));
    const base = yOf(Math.max(war.from, oldest));
    context.fillStyle = colors.shade;
    context.fillRect(AXIS_WIDTH, top, width - AXIS_WIDTH, base - top);
  }

  context.font = `600 13px ${FONT}`;
  context.textAlign = "right";
  context.lineWidth = 1;
  context.strokeStyle = colors.grid;
  context.fillStyle = colors.muted;
  const every = whole ? (perYear * 5 > 22 ? 5 : 10) : perYear < 32 ? 2 : 1;
  const labelEvery = whole ? every : every === 2 ? 4 : 5;
  for (let at = Math.ceil(oldest / every) * every; yOf(at) > 8; at += every) {
    if (at > story.end) break;
    const y = yOf(at);
    const labelled = at % labelEvery === 0;
    const ahead = at > year;
    context.globalAlpha = ahead ? 0.35 : labelled ? 1 : 0.5;
    context.beginPath();
    context.moveTo(AXIS_WIDTH, y);
    context.lineTo(width, y);
    context.stroke();
    const clear = Math.abs(y - nowY) > 16 && y < height - 6 && y > 10;
    if (labelled && clear) {
      context.globalAlpha = ahead ? 0.5 : 1;
      context.fillText(`${at}`, AXIS_WIDTH - 10, y + 4.5);
    }
  }
  context.globalAlpha = 0.35;
  context.strokeStyle = colors.text;
  context.beginPath();
  context.moveTo(AXIS_WIDTH, nowY);
  context.lineTo(width, nowY);
  context.stroke();
  context.globalAlpha = 1;
}

/** Names the wars. Goes over the lines, which can run through the names. */
function drawWarLabels(
  context: CanvasRenderingContext2D,
  { year, colors, warLabel }: LifeView,
  { yOf, oldest }: { yOf: (at: number) => number; oldest: number },
) {
  for (const war of WORLD_WARS) {
    if (war.from >= year || war.to <= oldest) continue;
    const top = yOf(Math.min(war.to, year));
    const base = yOf(Math.max(war.from, oldest));
    if (base - top < 18) continue;
    drawLabel(
      context,
      warLabel(war.id),
      AXIS_WIDTH + 8,
      base - 6,
      colors.muted,
      colors.card,
      600,
      "left",
    );
  }
}

/**
 * Partners' lines cross every half turn. Lifting one of them over the other
 * at every second crossing makes two waves read as a twisted strand.
 */
function drawCrossings(
  context: CanvasRenderingContext2D,
  { lines: [line] }: LifeBond,
  {
    from,
    to,
    halfTurn,
    trace,
    thickness,
    strength,
    colors,
  }: {
    from: number;
    to: number;
    halfTurn: number;
    trace: (line: LifeLine, from: number, to: number) => void;
    thickness: (line: LifeLine) => number;
    strength: (line: LifeLine) => number;
    colors: LifeColors;
  },
) {
  if (to <= from) return;
  // Highlighting fades lines, and a lifted piece would show through.
  if (strength(line) < 1) return;
  for (let n = Math.ceil(from / halfTurn); n * halfTurn < to; n++) {
    if (n % 2 !== 0) continue;
    const start = Math.max(from, (n - 0.42) * halfTurn);
    const end = Math.min(to, (n + 0.42) * halfTurn);
    if (end <= start) continue;
    context.globalAlpha = 1;
    context.lineCap = "butt";
    context.strokeStyle = colors.card;
    context.lineWidth = thickness(line) + 3;
    trace(line, start, end);
    context.lineCap = "round";
    context.strokeStyle = colors.roles[line.role];
    context.lineWidth = thickness(line);
    trace(line, Math.max(from, start - 0.03), Math.min(to, end + 0.03));
  }
}

/** Dots where people are born, and rings with a name where they die. */
function drawEnds(
  context: CanvasRenderingContext2D,
  story: LifeStory,
  { width, height, year, colors }: LifeView,
  {
    visible,
    xOf,
    yOf,
    oldest,
    strength,
  }: {
    visible: LifeLine[];
    xOf: (line: LifeLine, at: number) => number;
    yOf: (at: number) => number;
    oldest: number;
    strength: (line: LifeLine) => number;
  },
) {
  for (const line of visible) {
    context.globalAlpha = strength(line);
    if (line.born && line.start >= oldest) {
      context.fillStyle = colors.roles[line.role];
      context.beginPath();
      context.arc(xOf(line, line.start), yOf(line.start), 3.5, 0, 7);
      context.fill();
    }
    if (line.ending !== "died" || line.end >= year || line.end >= story.end) {
      continue;
    }
    const x = xOf(line, line.end);
    const y = yOf(line.end);
    context.fillStyle = colors.card;
    context.strokeStyle = colors.roles[line.role];
    context.lineWidth = 2.5;
    context.beginPath();
    context.arc(x, y, 5, 0, 7);
    context.fill();
    context.stroke();
    if (y > height - 8) continue;
    const label = `${line.person.firstName} †`;
    context.font = `650 13px ${FONT}`;
    const half = context.measureText(label).width / 2;
    const left = AXIS_WIDTH + half;
    drawLabel(
      context,
      label,
      Math.max(left, Math.min(width - half - 4, x)),
      y - 10,
      colors.muted,
      colors.card,
    );
  }
  context.globalAlpha = 1;
}

interface Head {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Text rows, of which the last ones are the lines' names. */
  rows: number;
  lines: LifeLine[];
}

/** Names whoever is there at this moment, stacked where names would touch. */
function drawHeads(
  context: CanvasRenderingContext2D,
  story: LifeStory,
  view: LifeView,
  {
    visible,
    xOf,
    nowY,
  }: {
    visible: LifeLine[];
    xOf: (line: LifeLine, at: number) => number;
    nowY: number;
  },
): Head[] {
  const { width, year, colors, kinOf, coupleKinOf } = view;
  const compact = width < 640;
  const isFocus = (line: LifeLine) => line.person === story.focus;
  const present = visible.filter((line) => line.end >= year);
  // Whoever is together right now shares a label.
  const groups: { lines: LifeLine[]; x: number }[] = [];
  for (const line of present) {
    const bond = story.bonds.find(
      ({ lines, start, end }) =>
        lines.includes(line) && start <= year && end >= year,
    );
    if (bond?.lines[1] === line) continue;
    const lines = bond ? [...bond.lines] : [line];
    const middle = lines.reduce((sum, own) => sum + xOf(own, year), 0);
    groups.push({ lines, x: middle / lines.length });
  }

  // Reserve space for the focus and selection first. Each row tracks the
  // occupied spans so that priority need not follow left-to-right order.
  const rank = ({ lines }: (typeof groups)[number]) =>
    lines.some(isFocus)
      ? 0
      : lines.some((line) => line.person.id === view.selectedId)
        ? 1
        : 2;
  groups.sort((a, b) => rank(a) - rank(b) || a.x - b.x);
  const occupied: { left: number; right: number; level: number }[] = [];
  const heads: Head[] = [];
  for (const { lines, x: anchor } of groups) {
    const elders = lines.filter((line) => line.role === "elder");
    const relative = lines.find((line) => line.role !== "in-law") ?? lines[0];
    const partner = lines.find((line) => line.role === "partner");
    const kin =
      elders.length === 2
        ? coupleKinOf(elders[0])
        : kinOf(isFocus(relative) && partner ? partner : relative);
    const names = lines.map(
      ({ person }, i) => person.firstName + (i < lines.length - 1 ? " &" : ""),
    );
    const showKin = !compact && kin !== "";
    const text = showKin ? [kin, ...names] : names;

    context.font = `650 13px ${FONT}`;
    const half =
      Math.max(...text.map((row) => context.measureText(row).width)) / 2 + 5;
    const x = Math.max(AXIS_WIDTH + half, Math.min(width - half - 2, anchor));
    let level = 0;
    while (
      occupied.some(
        (box) =>
          box.level === level && box.right > x - half && box.left < x + half,
      )
    )
      level++;
    const y = nowY - 16 - level * (compact ? 36 : 54);
    const fits = y - text.length * 16 >= 0;
    if (fits) occupied.push({ level, left: x - half, right: x + half });
    if (fits && (level > 0 || Math.abs(x - anchor) > 6)) {
      context.strokeStyle = colors.muted;
      context.globalAlpha = 0.5;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(anchor, nowY - 8);
      context.lineTo(x, y + 4);
      context.stroke();
      context.globalAlpha = 1;
    }
    if (fits)
      text.forEach((row, i) => {
        const isKin = showKin && i === 0;
        const line = isKin ? null : lines[i - (showKin ? 1 : 0)];
        drawLabel(
          context,
          row,
          x,
          y - (text.length - 1 - i) * 16,
          isKin ? colors.muted : colors.text,
          colors.card,
          isKin ? 500 : line && isFocus(line) ? 800 : 650,
        );
      });
    for (const line of lines) {
      context.fillStyle = colors.roles[line.role];
      context.strokeStyle = colors.card;
      context.lineWidth = 2.5;
      context.beginPath();
      context.arc(xOf(line, year), nowY, isFocus(line) ? 8 : 6, 0, 7);
      context.fill();
      context.stroke();
    }
    if (fits)
      heads.push({
        x0: x - half,
        x1: x + half,
        y0: y - text.length * 16 + 4,
        y1: y + 4,
        rows: text.length,
        lines,
      });
  }
  return heads;
}

function drawLabel(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  halo: string,
  weight = 650,
  align: CanvasTextAlign = "center",
) {
  context.font = `${weight} 13px ${FONT}`;
  context.textAlign = align;
  context.lineWidth = 4;
  context.strokeStyle = halo;
  context.strokeText(text, x, y);
  context.fillStyle = color;
  context.fillText(text, x, y);
}
