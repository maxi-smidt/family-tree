import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ShortcutHint } from "@/components/ui/shortcut-hint";
import {
  activeDialog,
  isAvailable,
  shortcutAria,
} from "@/lib/keyboardShortcuts";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStay: () => void;
  onSave: () => void;
  onDiscard: () => void;
};

export const UnsavedChangesDialog = ({
  open,
  onOpenChange,
  onStay,
  onSave,
  onDiscard,
}: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "unsaved-changes",
  });

  // There is no trigger that Radix could give the focus back to.
  const askedFrom = useRef<Element | null>(null);
  const restoreFocus = () => {
    if (document.activeElement && document.activeElement !== document.body)
      return;
    const previous = askedFrom.current;
    const target =
      previous instanceof HTMLElement &&
      previous !== document.body &&
      previous.isConnected &&
      isAvailable(previous)
        ? previous
        : activeDialog();
    target?.focus();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onOpenAutoFocus={() => {
          askedFrom.current = document.activeElement;
        }}
        onCloseAutoFocus={restoreFocus}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex flex-wrap gap-2 sm:gap-2 justify-end">
          <AlertDialogCancel onClick={onStay}>{t("stay")}</AlertDialogCancel>
          <AlertDialogAction
            variant="secondary"
            className="order-last sm:order-none"
            onClick={onSave}
            data-shortcut="save"
            aria-keyshortcuts={shortcutAria("save")}
          >
            {t("save")}
            <ShortcutHint shortcut="save" />
          </AlertDialogAction>
          <AlertDialogAction variant="destructive" onClick={onDiscard}>
            {t("discard")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
