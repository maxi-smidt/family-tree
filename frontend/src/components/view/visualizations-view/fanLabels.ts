import type { GraphPerson } from "@/lib/family-graph/familyGraph";
import type { FanCell } from "@/lib/family-graph/fanLayout";

// Keep a recognisable part of a name even in the outermost ring. The full
// name and dates are always available on focus and on the selection bar.
function shorten(value: string, limit: number) {
  const chars = Array.from(value);
  if (chars.length <= limit) return value;
  return limit < 3 ? chars[0] : chars.slice(0, limit - 1).join("") + "…";
}

export function fanLabel(
  cell: FanCell,
  person: GraphPerson | null,
  radius: number,
  depth: number,
) {
  const angle = (cell.startAngle + cell.endAngle) / 2;
  const span = cell.endAngle - cell.startAngle;
  const center = cell.ring === 0;
  const radial = !center && radius * span < depth * 1.32;
  const across = center
    ? depth * 1.5
    : radial
      ? (radius - depth / 2) * span
      : depth;
  if (across < 11) return null;
  const size = center
    ? Math.min(17, depth * 0.39)
    : Math.min(
        14,
        Math.max(10, Math.floor(across / 3.8)),
        Math.max(10, Math.floor(depth / 5)),
      );
  const lineHeight = size + 2;
  const maxLines = Math.max(
    1,
    Math.min(3, Math.floor((across - 4) / lineHeight)),
  );
  const room = center
    ? depth * 1.55
    : radial
      ? depth - 9
      : 2 * (radius - maxLines * lineHeight * 0.4) * Math.sin(span / 2) - 7;
  if (room < size * 0.7) return null;
  const limit = Math.max(1, Math.floor(room / (size * 0.57)));
  let lines = ["?"];
  if (person) {
    const { member, birthSurname, birthName, birth, end, endKind } = person;
    const born = birth === null ? "" : String(Math.floor(birth));
    const dates =
      endKind === "died" && end !== null
        ? (born ? born + "–" : "† ") + Math.floor(end)
        : born && "* " + born;
    const parts = [member.firstName, birthSurname].filter(Boolean);
    const initials = parts.map((part) => Array.from(part)[0]).join("");
    if (maxLines === 1 && birthName.length > limit) {
      lines = [
        parts[0]?.length <= limit
          ? parts[0]
          : Array.from(initials).slice(0, limit).join(""),
      ];
    } else {
      lines =
        birthName.length <= limit && !center
          ? [birthName]
          : parts.map((part) => shorten(part, limit));
      if (lines.length < maxLines && dates && dates.length <= limit)
        lines.push(dates);
    }
  }
  const degrees = (angle * 180) / Math.PI;
  // Always read from left to right, including the two ends of the fan.
  const rotation = center
    ? 0
    : radial
      ? degrees + (angle < 0 ? 90 : -90)
      : degrees > 90
        ? degrees - 180
        : degrees < -90
          ? degrees + 180
          : degrees;
  return {
    lines,
    size,
    lineHeight,
    x: Math.sin(angle) * radius,
    y: -Math.cos(angle) * radius,
    rotation,
  };
}
