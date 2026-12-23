import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMemberStore } from "@/hooks/useMemberStore";
import type { Member } from "@/types/member";

const PARTNER_TYPES = new Set(["partner", "married", "divorced"]);

export interface Relative {
  member: Member;
  /** How they are related: "Father", "Wife", "Daughter". */
  relation: string;
}

export interface FamilyGroup {
  key: "parents" | "partners" | "children" | "siblings";
  label: string;
  people: Relative[];
}

const genderKey = (member: Member) =>
  member.gender === "m" ? "male" : member.gender === "f" ? "female" : "other";

const isChildOf = (member: Member, parentId: string) =>
  member.parents.paternalParent === parentId ||
  member.parents.maternalParent === parentId;

const byBirth = (a: Member, b: Member) =>
  (a.date.birthSort ?? a.date.birth ?? "").localeCompare(
    b.date.birthSort ?? b.date.birth ?? "",
  );

/** A person's closest relatives, grouped by relation; empty groups left out. */
export function useMemberFamily(member: Member): FamilyGroup[] {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.family" });
  const members = useMemberStore((s) => s.members);

  return useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    const parentIds = [
      member.parents.paternalParent,
      member.parents.maternalParent,
    ].filter((id): id is string => !!id);

    const partnerTypes = new Map<string, string>();
    for (const m of members) {
      for (const r of m.relations ?? []) {
        if (!PARTNER_TYPES.has(r.relationType)) continue;
        if (r.fromMemberId === member.id)
          partnerTypes.set(r.toMemberId, r.relationType);
        if (r.toMemberId === member.id)
          partnerTypes.set(r.fromMemberId, r.relationType);
      }
    }
    partnerTypes.delete(member.id);

    const loaded = (ids: Iterable<string>) =>
      [...ids].map((id) => byId.get(id)).filter((m): m is Member => !!m);
    const others = members.filter((m) => m.id !== member.id);
    const relatives = (
      people: Member[],
      relation: "parent" | "child" | "sibling",
    ): Relative[] =>
      people.map((m) => ({
        member: m,
        relation: t(`relation.${relation}.${genderKey(m)}`),
      }));

    const groups: FamilyGroup[] = [
      {
        key: "parents",
        label: t("parents"),
        people: relatives(loaded(parentIds), "parent"),
      },
      {
        key: "partners",
        label: t("partners"),
        people: loaded(partnerTypes.keys()).map((m) => {
          const type = partnerTypes.get(m.id);
          return {
            member: m,
            relation:
              type === "married"
                ? t(`relation.spouse.${genderKey(m)}`)
                : type === "divorced"
                  ? t("relation.former-partner")
                  : t("relation.partner"),
          };
        }),
      },
      {
        key: "children",
        label: t("children"),
        people: relatives(
          others.filter((m) => isChildOf(m, member.id)).sort(byBirth),
          "child",
        ),
      },
      {
        key: "siblings",
        label: t("siblings"),
        people: relatives(
          others
            .filter((m) => parentIds.some((id) => isChildOf(m, id)))
            .sort(byBirth),
          "sibling",
        ),
      },
    ];
    return groups.filter((g) => g.people.length > 0);
  }, [members, member, t]);
}
