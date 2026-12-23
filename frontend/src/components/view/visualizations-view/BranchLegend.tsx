import { useTranslation } from "react-i18next";
import {
  BRANCH_KEYS,
  type Branches,
  type FamilyGraph,
} from "@/lib/family-graph/familyGraph";
import { branchColor, tint } from "./chartColors";
import { LegendItem } from "./ChartFrame";

/** Names the sides of the family by the grandparent heading each of them. */
export function BranchLegend({
  graph,
  branches,
  tintPercent,
}: {
  graph: FamilyGraph;
  branches: Branches;
  /** Matches areas that are filled with a tint of the branch colour. */
  tintPercent?: number;
}) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const heads = BRANCH_KEYS.flatMap((key) => {
    const person = graph.people.get(branches.heads[key] ?? "");
    return person ? [{ key, person }] : [];
  });
  const surnames = heads.map(({ person }) => person.birthSurname);
  const fill = (color: string) =>
    tintPercent === undefined ? color : tint(color, tintPercent);
  return (
    <>
      {heads.map(({ key, person }) => {
        // Two sides can share a surname; then only the full name tells them
        // apart.
        const { birthSurname } = person;
        const unique =
          birthSurname &&
          surnames.filter((name) => name === birthSurname).length === 1;
        return (
          <LegendItem key={key} color={fill(branchColor(key))}>
            {t("branch-side", {
              name: unique ? birthSurname : person.birthName,
            })}
          </LegendItem>
        );
      })}
      <LegendItem color={fill(branchColor("joined"))}>
        {t("branch-joined")}
      </LegendItem>
    </>
  );
}
