/** Whether an SVG dash pattern draws gaps ("0" is how styles say "solid"). */
export function isDashed(
  dasharray: string | number | null | undefined,
): boolean {
  if (dasharray == null) return false;
  return String(dasharray)
    .split(/[\s,]+/)
    .some((length) => Number.parseFloat(length) > 0);
}

/**
 * Split an edge path made of straight lines and rounded corners ("M", "L" and
 * "Q" commands) into one path per line or corner. Corners without a size are
 * left out. A path with any other command is returned whole.
 */
export function splitEdgePath(path: string): string[] {
  const commands = path.match(/[a-df-z][^a-df-z]*/gi) ?? [];
  const parts: string[] = [];
  let from: string | null = null;

  for (const command of commands) {
    const type = command[0];
    const numbers = command.slice(1).match(/-?[\d.]+(?:e[-+]?\d+)?/gi) ?? [];
    const to = numbers.slice(-2).join(",");
    if (type === "M") {
      from = to;
      continue;
    }
    if (from === null || (type !== "L" && type !== "Q")) return [path];
    if (to !== from) {
      parts.push(
        type === "L"
          ? `M${from}L${to}`
          : `M${from}Q${numbers.slice(0, 2).join(",")} ${to}`,
      );
    }
    from = to;
  }

  return parts.length > 0 ? parts : [path];
}
