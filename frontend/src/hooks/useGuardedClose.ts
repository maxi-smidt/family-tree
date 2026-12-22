import { useCallback, useId, useRef } from "react";
import { useUnsavedChangesStore } from "./useUnsavedChangesStore";
import { useUnsavedGuard } from "./useUnsavedGuard";

interface GuardedCloseOptions {
  isDirty: boolean;
  /** Persist the dialog's content; resolves to whether that worked. */
  save: () => Promise<boolean>;
  /** Only needed when a parent closes the dialog through this guard too. */
  id?: string;
}

/** Ask before a dialog with unsaved changes closes, with the same question
 *  that navigating away asks. Pass every way for the user to close the dialog
 *  through `guardClose`; close directly once its content has been saved. */
export const useGuardedClose = ({ isDirty, save, id }: GuardedCloseOptions) => {
  const ownId = useId();
  const guardId = id ?? ownId;

  // "Save" in the question must not repeat a save that is still running.
  const latestSave = useRef(save);
  latestSave.current = save;
  const running = useRef<Promise<boolean> | null>(null);
  const saveOnce = useCallback(() => {
    running.current ??= latestSave.current().finally(() => {
      running.current = null;
    });
    return running.current;
  }, []);

  useUnsavedGuard(guardId, isDirty, saveOnce);

  const guardClose = useCallback(
    (close: () => void) =>
      useUnsavedChangesStore.getState().guardClose(guardId, close),
    [guardId],
  );

  return { save: saveOnce, guardClose };
};
