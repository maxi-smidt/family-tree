import { useState } from "react";
import { Connection } from "@xyflow/react";
import { RelationType } from "@/types/member";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { reportSaveError } from "@/lib/saveError";

export const useRelationCreation = () => {
  const { members, addRelation, removeRelation, runHistoryGroup } =
    useMemberStore();
  const { visibleRelationTypes, toggleRelationType } = useFamilyTreeSettings();

  const [newRelation, setNewRelation] = useState<Connection | null>(null);
  const isDialogOpen = !!newRelation;

  const closeDialog = () => {
    setNewRelation(null);
  };

  // Two people have one relation besides parenthood, so picking a type replaces
  // the old one. The new one is saved first: if that fails, nothing is lost.
  const replaceRelation = async (
    fromId: string,
    toId: string,
    type: RelationType,
  ) => {
    const existing = [
      ...relationsBetween(fromId, toId),
      ...relationsBetween(toId, fromId),
    ];
    if (!existing.some((r) => r.relationType === type))
      await addRelation(fromId, toId, type);
    for (const r of existing) {
      if (r.relationType !== type)
        await removeRelation(r.fromMemberId, r.toMemberId, r.relationType);
    }
  };

  const relationsBetween = (fromId: string, toId: string) =>
    (members.find((m) => m.id === fromId)?.relations ?? [])
      .filter((r) => r.toMemberId === toId && r.relationType !== "parent")
      .map((r) => ({ ...r, fromMemberId: fromId }));

  const confirmRelation = (type: RelationType) => {
    if (newRelation) {
      const { source, target } = newRelation;
      void reportSaveError(
        runHistoryGroup(() => replaceRelation(source, target, type)),
      );
      if (!visibleRelationTypes.includes(type)) {
        toggleRelationType(type);
      }
    }

    setNewRelation(null);
  };

  return {
    newRelation,
    setNewRelation,
    isDialogOpen,
    closeDialog,
    confirmRelation,
  };
};
