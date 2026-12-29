import { toast } from "sonner";
import i18n from "@/i18n/i18n";

/**
 * Wait for a save whose caller has no error handling of its own, and say so
 * when it fails. Resolves to whether it went through.
 */
export async function reportSaveError(
  save: Promise<unknown>,
): Promise<boolean> {
  try {
    await save;
    return true;
  } catch (error) {
    console.error(error);
    toast.error(i18n.t("common.save-error"));
    return false;
  }
}
