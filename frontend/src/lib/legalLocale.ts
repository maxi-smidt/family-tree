/**
 * Supported locales for the legal documents (Terms / Privacy / Impressum).
 * Kept in sync with the backend `LEGAL_LOCALES` / `LEGAL_DEFAULT_LOCALE`
 * (`app/services/legal_defaults.py`). German is authoritative; English is a
 * secondary translation. The dialogs open in the language of the app. The backend falls back to German when a
 * requested locale's body is empty.
 */
export const LEGAL_LOCALES = ["de", "en"] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];
export const LEGAL_DEFAULT_LOCALE: LegalLocale = "de";

/** The legal locale to show first to someone using the app in `language`. */
export const legalLocaleFor = (language: string | undefined): LegalLocale =>
  LEGAL_LOCALES.find((locale) => language?.split("-")[0] === locale) ??
  LEGAL_DEFAULT_LOCALE;
