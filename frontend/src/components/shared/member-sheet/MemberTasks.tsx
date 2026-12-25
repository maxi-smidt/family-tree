import { Member } from "@/types/member";
import { useTaskStore } from "@/hooks/useTaskStore";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Circle, Plus, Pencil, Trash2 } from "lucide-react";
import { TaskDialog } from "./TaskDialog";
import { PanelSection } from "./PanelSection";
import { useTranslation } from "react-i18next";
import { useContentManager } from "@/hooks/useContentManager";
import { compareTasks, type ResearchTask } from "@/types/task";
import { cn } from "@/lib/utils";
import { ConfirmDeleteDialog } from "@/components/shared/dialog/ConfirmDeleteDialog";
import { reportSaveError } from "@/lib/saveError";

type Props = {
  member: Member;
  canEdit: boolean;
};

export const MemberTasks = ({ member, canEdit }: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.member-sheet.tasks",
  });
  const allTasks = useTaskStore((s) => s.tasks);
  const removeTask = useTaskStore((s) => s.removeTask);
  const setTaskDone = useTaskStore((s) => s.setTaskDone);

  const {
    isDialogOpen,
    setIsDialogOpen,
    editingItem: editingTask,
    itemToDelete: taskToDelete,
    handleAdd,
    handleEdit,
    handleDelete,
    openDeleteDialog,
    closeDeleteDialog,
  } = useContentManager<ResearchTask>(removeTask);

  const tasks = allTasks
    .filter((task) => task.linkedMemberIds.includes(member.id))
    .sort(compareTasks);

  return (
    <>
      <PanelSection
        title={t("title")}
        count={tasks.length}
        actions={
          canEdit && (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={handleAdd}
            >
              <Plus />
              {t("add")}
            </Button>
          )
        }
      >
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("no-tasks")}</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {tasks.map((task) => {
              const Icon = task.done ? CheckCircle2 : Circle;
              const icon = (
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-4",
                    task.done ? "text-success" : "text-muted-foreground",
                  )}
                />
              );
              return (
                <li
                  key={task.id}
                  className="flex items-start gap-1 px-2 py-1.5"
                >
                  {canEdit ? (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      type="button"
                      aria-label={task.done ? t("mark-open") : t("mark-done")}
                      title={task.done ? t("mark-open") : t("mark-done")}
                      onClick={() =>
                        void reportSaveError(setTaskDone(task.id, !task.done))
                      }
                    >
                      {icon}
                    </Button>
                  ) : (
                    <span className="grid size-8 shrink-0 place-items-center">
                      {icon}
                    </span>
                  )}
                  <div className="min-w-0 flex-1 py-1.5">
                    <p
                      className={cn(
                        "text-sm font-medium",
                        task.done && "text-muted-foreground line-through",
                      )}
                    >
                      {task.title}
                    </p>
                    {task.notes && (
                      <p className="mt-0.5 text-xs whitespace-pre-wrap text-muted-foreground">
                        {task.notes}
                      </p>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        type="button"
                        aria-label={t("edit")}
                        onClick={() => handleEdit(task)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        type="button"
                        aria-label={t("delete")}
                        onClick={() => openDeleteDialog(task)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PanelSection>

      <TaskDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        task={editingTask}
        initialMemberId={member.id}
      />

      <ConfirmDeleteDialog
        open={!!taskToDelete}
        onOpenChange={closeDeleteDialog}
        onConfirm={handleDelete}
        title={t("delete-dialog.title")}
        description={t("delete-dialog.description")}
        cancelText={t("delete-dialog.cancel")}
        confirmText={t("delete-dialog.delete")}
      />
    </>
  );
};
