import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "i18nextLng";

/** A fresh copy of the module, as after a page load. */
async function freshI18n() {
  vi.resetModules();
  const module = await import("./i18n");
  return { ...module, i18n: module.default };
}

function failToLoad(language: string) {
  vi.doMock(`./locales/${language}.json`, () => {
    throw new Error("offline");
  });
}

describe("i18n", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.doUnmock("./locales/en.json");
    vi.doUnmock("./locales/de.json");
    localStorage.clear();
  });

  it("starts in German with only the German texts", async () => {
    const { i18n, loadInitialLanguage } = await freshI18n();
    await loadInitialLanguage();

    expect(i18n.t("common.german")).toBe("Deutsch");
    expect(i18n.resolvedLanguage).toBe("de");
    expect(i18n.hasResourceBundle("en", "translation")).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("starts in the stored language with only its texts", async () => {
    localStorage.setItem(STORAGE_KEY, "en");
    const { i18n, loadInitialLanguage } = await freshI18n();
    await loadInitialLanguage();

    expect(i18n.t("common.german")).toBe("German");
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.hasResourceBundle("de", "translation")).toBe(false);
  });

  it("loads the other language when switching and remembers it", async () => {
    const { i18n, loadInitialLanguage, switchLanguage } = await freshI18n();
    await loadInitialLanguage();
    await switchLanguage("en");

    expect(i18n.t("common.german")).toBe("German");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("en");
  });

  it("keeps the language that was picked last", async () => {
    const { i18n, loadInitialLanguage, switchLanguage } = await freshI18n();
    await loadInitialLanguage();
    // English still has to load when the user goes back to German.
    await Promise.all([switchLanguage("en"), switchLanguage("de")]);

    expect(i18n.language).toBe("de");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("de");
  });

  it("stays in the current language when the other can't be loaded", async () => {
    failToLoad("en");
    const { i18n, loadInitialLanguage, switchLanguage } = await freshI18n();
    await loadInitialLanguage();

    await expect(switchLanguage("en")).rejects.toThrow();
    expect(i18n.t("common.german")).toBe("Deutsch");
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("starts in another language when the stored one can't be loaded", async () => {
    localStorage.setItem(STORAGE_KEY, "de");
    failToLoad("de");
    const { i18n, loadInitialLanguage } = await freshI18n();
    await loadInitialLanguage();

    expect(i18n.t("common.german")).toBe("German");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("de");
  });

  it("reports when no language can be loaded", async () => {
    failToLoad("de");
    failToLoad("en");
    const { loadInitialLanguage } = await freshI18n();

    await expect(loadInitialLanguage()).rejects.toThrow();
  });
});
