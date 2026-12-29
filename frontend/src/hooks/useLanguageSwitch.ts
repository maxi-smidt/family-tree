import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { switchLanguage, type Language } from "@/i18n/i18n";

/** Switches the app's language, and says so when its texts can't be loaded. */
export function useLanguageSwitch() {
  const { t } = useTranslation();
  return useCallback(
    (language: Language) => {
      switchLanguage(language).catch(() => {
        toast.error(t("common.language-load-failed"));
      });
    },
    [t],
  );
}
