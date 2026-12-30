import type { Member } from "@/types/member";

const MAX_SUGGESTIONS = 5;

/** Every place the people of this tree name, the most used first. */
export function knownPlaces(members: Member[]): string[] {
  const uses = new Map<string, number>();
  for (const member of members) {
    for (const place of [
      member.birthplace,
      member.hometown,
      member.cemetery,
      ...member.placesLived.map(({ location }) => location),
    ]) {
      const name = place?.trim();
      if (name) uses.set(name, (uses.get(name) ?? 0) + 1);
    }
  }
  return [...uses].sort((a, b) => b[1] - a[1]).map(([place]) => place);
}

/** Those with a word that starts like `text`, accents and case aside. */
export function matchingPlaces(places: string[], text: string): string[] {
  const wanted = fold(text);
  if (!wanted) return [];
  return places
    .filter((place) => {
      const name = fold(place);
      return (
        name !== wanted &&
        (name.startsWith(wanted) || name.includes(` ${wanted}`))
      );
    })
    .slice(0, MAX_SUGGESTIONS);
}

/** OpenStreetMap's full name without the postcode in the middle of it. */
export function placeName(displayName: string): string {
  return displayName
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !/^\d[\d\s-]*$/.test(part))
    .join(", ");
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
