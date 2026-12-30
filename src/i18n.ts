/**
 * UI language selection.
 *
 * Obsidian's own language setting is authoritative: any Chinese (`zh`, `zh-CN`,
 * `zh-TW`, …) gets Chinese, every other language falls back to English. The
 * choice is made at runtime from Obsidian, not from the OS or browser locale.
 */

export type UiLanguage = "en" | "zh";

let languageOverride: UiLanguage | null = null;
let detectedLanguage: UiLanguage | null = null;

/** Resolve an Obsidian language code to our two supported UI languages. */
export function resolveUiLanguage(raw: string | null | undefined): UiLanguage {
  if (!raw) return "en";
  const normalized = raw.trim().toLowerCase();
  if (normalized === "zh" || normalized.startsWith("zh-") || normalized.startsWith("zh_")) {
    return "zh";
  }
  return "en";
}

function readObsidianLanguage(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const obsidian = require("obsidian") as { getLanguage?: () => string };
    if (typeof obsidian.getLanguage === "function") {
      const value = obsidian.getLanguage();
      if (typeof value === "string" && value.length > 0) return value;
    }
  } catch {
    // Not running inside Obsidian (unit tests / plain Node).
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem("language");
    }
  } catch {
    // localStorage unavailable.
  }
  return null;
}

export function getUiLanguage(): UiLanguage {
  if (languageOverride) return languageOverride;
  if (!detectedLanguage) detectedLanguage = resolveUiLanguage(readObsidianLanguage());
  return detectedLanguage;
}

/** Pick the text matching the current UI language. */
export function L(english: string, chinese: string): string {
  return getUiLanguage() === "zh" ? chinese : english;
}

/** Tests only: force a language, or pass `null` to restore auto-detection. */
export function setUiLanguageForTesting(value: UiLanguage | null): void {
  languageOverride = value;
  detectedLanguage = value;
}
