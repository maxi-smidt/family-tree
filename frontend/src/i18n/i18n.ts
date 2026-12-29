import i18n from "i18next";
import { initReactI18next } from "react-i18next";

const LANGUAGE_STORAGE_KEY = "i18nextLng";

/** Each language's texts are a chunk of their own, fetched when needed. */
const LOAD_TEXTS = {
  en: () => import("./locales/en.json"),
  de: () => import("./locales/de.json"),
};

export type Language = keyof typeof LOAD_TEXTS;

export const SUPPORTED_LANGUAGES = Object.keys(LOAD_TEXTS) as Language[];
const DEFAULT_LANGUAGE: Language = "de";

function storedLanguage(): Language {
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  return (
    SUPPORTED_LANGUAGES.find((language) => language === stored) ??
    DEFAULT_LANGUAGE
  );
}

// Starts without texts: `loadInitialLanguage` adds those of one language.
// There is no fallback language, because it would have to be loaded as well;
// scripts/check-i18n.mjs makes sure that every language has every text.
void i18n.use(initReactI18next).init({
  resources: {},
  lng: storedLanguage(),
  fallbackLng: false,
  interpolation: {
    escapeValue: false,
  },
});

/** Fetches a language's texts, unless they are already there. */
export async function loadLanguage(language: Language): Promise<void> {
  if (i18n.hasResourceBundle(language, "translation")) return;
  const texts = await LOAD_TEXTS[language]();
  i18n.addResourceBundle(language, "translation", texts.default);
}

let requestedLanguage: Language | null = null;

/**
 * Switches the app to a language and remembers the choice. Until its texts
 * have arrived the app stays in the current language, and it stays there if
 * they can't be loaded (the promise rejects then).
 */
export async function switchLanguage(language: Language): Promise<void> {
  requestedLanguage = language;
  await loadLanguage(language);
  // Another language was picked while this one was loading.
  if (requestedLanguage !== language) return;
  await i18n.changeLanguage(language);
  localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
}

/**
 * Loads the language the app starts in. If its texts can't be fetched, the
 * app starts in another one for now, without changing the stored choice.
 */
export async function loadInitialLanguage(): Promise<void> {
  const preferred = storedLanguage();
  const candidates = [
    preferred,
    ...SUPPORTED_LANGUAGES.filter((language) => language !== preferred),
  ];
  let failure: unknown;
  for (const language of candidates) {
    try {
      await loadLanguage(language);
      await i18n.changeLanguage(language);
      return;
    } catch (error) {
      failure ??= error;
    }
  }
  throw failure;
}

export default i18n;
