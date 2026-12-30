import { L } from "./i18n";

export type PageSizeKey = "A4" | "A5" | "B5" | "16K" | "32K" | "Letter" | "Legal" | "Custom";
export type MermaidFitMode = "fit-width" | "upscale" | "percent" | "original";
export type MarginPreset = "default" | "narrow" | "none" | "custom";
export type StylePresetKey = "minimal" | "academic" | "modern";
export type Orientation = "portrait" | "landscape";

export interface PdfExportSettings {
  /** Global page scale multiplier (0.5 – 1.5). Mirrors Chromium print "scale". */
  scale: number;
  mermaidFit: MermaidFitMode;
  /** Only used when mermaidFit === "percent". Relative to the content box width. */
  mermaidPercent: number;

  pageSize: PageSizeKey;
  customWidthMm: number;
  customHeightMm: number;
  orientation: Orientation;

  marginPreset: MarginPreset;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;

  preset: StylePresetKey;
  showTitle: boolean;
  showHeader: boolean;
  showFooter: boolean;
  bookmarks: boolean;
  metadata: boolean;
  /** Open the finished PDF in the system viewer after export. */
  openAfterExport: boolean;
}

export const PAGE_SIZES_MM = {
  A4: { w: 210, h: 297 },
  A5: { w: 148, h: 210 },
  /** ISO B5. */
  B5: { w: 176, h: 250 },
  /** 国内常用 16 开（185 × 260 mm）。 */
  "16K": { w: 185, h: 260 },
  /** 国内常用 32 开（130 × 184 mm）。 */
  "32K": { w: 130, h: 184 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
} as const;

export const MM_PER_INCH = 25.4;
export const PX_PER_INCH = 96;
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 1.5;
export const MERMAID_PERCENT_MIN = 20;
export const MERMAID_PERCENT_MAX = 200;
export const CUSTOM_PAGE_MIN_MM = 10;
export const CUSTOM_PAGE_MAX_MM = 2000;
export const MARGIN_MIN_MM = 0;
export const MARGIN_MAX_MM = 2000;

export const DEFAULT_SETTINGS: PdfExportSettings = {
  scale: 1,
  mermaidFit: "fit-width",
  mermaidPercent: 100,

  pageSize: "A4",
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: "portrait",

  marginPreset: "default",
  marginTopMm: 16,
  marginBottomMm: 16,
  marginLeftMm: 16,
  marginRightMm: 16,

  preset: "minimal",
  showTitle: true,
  showHeader: true,
  showFooter: true,
  bookmarks: true,
  metadata: true,
  openAfterExport: false,
};

const BOOLEAN_SETTING_KEYS = [
  "showTitle",
  "showHeader",
  "showFooter",
  "bookmarks",
  "metadata",
  "openAfterExport",
] as const;

const PAGE_SIZE_VALUES: readonly PageSizeKey[] = [
  ...(Object.keys(PAGE_SIZES_MM) as Array<Exclude<PageSizeKey, "Custom">>),
  "Custom",
];
const ORIENTATION_VALUES: readonly Orientation[] = ["portrait", "landscape"];
const MARGIN_PRESET_VALUES: readonly MarginPreset[] = ["default", "narrow", "none", "custom"];
const MERMAID_FIT_VALUES: readonly MermaidFitMode[] = ["fit-width", "upscale", "percent", "original"];
const STYLE_PRESET_VALUES: readonly StylePresetKey[] = ["minimal", "academic", "modern"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  // Numeric strings are deliberately rejected: loadData() may return data written
  // by an older or hand-edited settings file, and silently coercing "1.2" hides bugs.
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Build a complete, validated settings object from untrusted persisted data.
 *
 * Every known field is accepted only when it has the right type and a valid
 * domain; anything else falls back to its default. The input is never mutated
 * and unknown keys are dropped, so callers can pass `loadData()` straight in.
 */
export function normalizeSettings(raw: unknown): PdfExportSettings {
  const settings: PdfExportSettings = { ...DEFAULT_SETTINGS };
  if (!isPlainObject(raw)) return settings;

  for (const key of BOOLEAN_SETTING_KEYS) {
    settings[key] = pickBoolean(raw[key], settings[key]);
  }

  settings.pageSize = pickEnum(raw.pageSize, PAGE_SIZE_VALUES, settings.pageSize);
  settings.orientation = pickEnum(raw.orientation, ORIENTATION_VALUES, settings.orientation);
  settings.marginPreset = pickEnum(raw.marginPreset, MARGIN_PRESET_VALUES, settings.marginPreset);
  settings.mermaidFit = pickEnum(raw.mermaidFit, MERMAID_FIT_VALUES, settings.mermaidFit);
  settings.preset = pickEnum(raw.preset, STYLE_PRESET_VALUES, settings.preset);

  settings.scale = pickNumber(raw.scale, settings.scale, SCALE_MIN, SCALE_MAX);
  settings.mermaidPercent = pickNumber(
    raw.mermaidPercent,
    settings.mermaidPercent,
    MERMAID_PERCENT_MIN,
    MERMAID_PERCENT_MAX,
  );
  settings.customWidthMm = pickNumber(
    raw.customWidthMm,
    settings.customWidthMm,
    CUSTOM_PAGE_MIN_MM,
    CUSTOM_PAGE_MAX_MM,
  );
  settings.customHeightMm = pickNumber(
    raw.customHeightMm,
    settings.customHeightMm,
    CUSTOM_PAGE_MIN_MM,
    CUSTOM_PAGE_MAX_MM,
  );
  settings.marginTopMm = pickNumber(
    raw.marginTopMm,
    settings.marginTopMm,
    MARGIN_MIN_MM,
    MARGIN_MAX_MM,
  );
  settings.marginBottomMm = pickNumber(
    raw.marginBottomMm,
    settings.marginBottomMm,
    MARGIN_MIN_MM,
    MARGIN_MAX_MM,
  );
  settings.marginLeftMm = pickNumber(
    raw.marginLeftMm,
    settings.marginLeftMm,
    MARGIN_MIN_MM,
    MARGIN_MAX_MM,
  );
  settings.marginRightMm = pickNumber(
    raw.marginRightMm,
    settings.marginRightMm,
    MARGIN_MIN_MM,
    MARGIN_MAX_MM,
  );

  return settings;
}

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, value));
}

export function getPageMm(
  s: Pick<PdfExportSettings, "pageSize" | "customWidthMm" | "customHeightMm" | "orientation">,
): { w: number; h: number } {
  const base =
    s.pageSize === "Custom"
      ? { w: s.customWidthMm, h: s.customHeightMm }
      : PAGE_SIZES_MM[s.pageSize];
  return s.orientation === "landscape" ? { w: base.h, h: base.w } : { w: base.w, h: base.h };
}

export function getMarginsMm(s: PdfExportSettings): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  switch (s.marginPreset) {
    case "none":
      return { top: 0, bottom: 0, left: 0, right: 0 };
    case "narrow":
      return { top: 8, bottom: 8, left: 8, right: 8 };
    case "default":
      return { top: 16, bottom: 16, left: 16, right: 16 };
    case "custom":
    default:
      return {
        top: s.marginTopMm,
        bottom: s.marginBottomMm,
        left: s.marginLeftMm,
        right: s.marginRightMm,
      };
  }
}

export interface LayoutMetrics {
  pageWpx: number;
  pageHpx: number;
  marginTopPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
  marginRightPx: number;
  /** CSS-px width of the content column in *layout* coordinates (i.e. at scale = 1). */
  contentWpx: number;
  /** CSS-px height of one content page in layout coordinates. */
  contentHpx: number;
  scale: number;
}

export function getLayoutMetrics(s: PdfExportSettings): LayoutMetrics {
  const page = getPageMm(s);
  const m = getMarginsMm(s);
  const scale = clampScale(s.scale);
  const pageWpx = (page.w / MM_PER_INCH) * PX_PER_INCH;
  const pageHpx = (page.h / MM_PER_INCH) * PX_PER_INCH;
  const marginTopPx = (m.top / MM_PER_INCH) * PX_PER_INCH;
  const marginBottomPx = (m.bottom / MM_PER_INCH) * PX_PER_INCH;
  const marginLeftPx = (m.left / MM_PER_INCH) * PX_PER_INCH;
  const marginRightPx = (m.right / MM_PER_INCH) * PX_PER_INCH;
  return {
    pageWpx,
    pageHpx,
    marginTopPx,
    marginBottomPx,
    marginLeftPx,
    marginRightPx,
    contentWpx: (pageWpx - marginLeftPx - marginRightPx) / scale,
    contentHpx: (pageHpx - marginTopPx - marginBottomPx) / scale,
    scale,
  };
}

/**
 * How much of a page an image / diagram may occupy.
 *
 * Deliberately below 100%: a heading usually sits right above the media, and
 * Chromium does not reliably honour `break-after: avoid` for a block that would
 * still not fit — leaving the heading alone on an otherwise empty page. At 0.88
 * a heading plus the media fit on the same page.
 */
export const MEDIA_PAGE_RATIO = 0.88;

/** Max rendered height (layout px) for images, diagrams and other media. */
export function getMediaMaxHeightPx(s: PdfExportSettings): number {
  return Math.max(48, Math.floor(getLayoutMetrics(s).contentHpx * MEDIA_PAGE_RATIO));
}

export interface SettingIssue {
  level: "error" | "warn";
  message: string;
}

/**
 * Sanity check for a settings combination that would render an unusable page.
 *
 * The margins are user-entered numbers, so it is entirely possible to ask for
 * 40 mm left + 40 mm right on an A5 page and end up with a negative content
 * column. Chromium does not complain about that — it just lays nothing out and
 * silently produces empty or clipped pages, so we refuse before printing.
 */
export function validateSettings(s: PdfExportSettings): SettingIssue[] {
  const issues: SettingIssue[] = [];

  // Defensive: persisted settings are normalized on load, but a hand-built
  // settings object with an unknown page-size key would make getPageMm() read
  // an undefined entry. Report it instead of throwing.
  const knownPageSize =
    s.pageSize === "Custom" || Object.prototype.hasOwnProperty.call(PAGE_SIZES_MM, s.pageSize);
  if (!knownPageSize) {
    issues.push({
      level: "error",
      message: L("Invalid page size (unknown paper type)", "页面尺寸无效（未知的纸张类型）"),
    });
    return issues;
  }

  const page = getPageMm(s);
  const m = getMarginsMm(s);

  if (!Number.isFinite(page.w) || !Number.isFinite(page.h) || page.w <= 0 || page.h <= 0) {
    issues.push({
      level: "error",
      message: L(
        "Invalid page size (width and height must be greater than 0)",
        "页面尺寸无效（宽高必须大于 0）",
      ),
    });
    return issues;
  }

  // The custom paper size is only in effect when the user selected "Custom";
  // stale custom numbers must not reject an A4/A5 export.
  if (s.pageSize === "Custom") {
    const widthOk =
      Number.isFinite(s.customWidthMm) &&
      s.customWidthMm >= CUSTOM_PAGE_MIN_MM &&
      s.customWidthMm <= CUSTOM_PAGE_MAX_MM;
    const heightOk =
      Number.isFinite(s.customHeightMm) &&
      s.customHeightMm >= CUSTOM_PAGE_MIN_MM &&
      s.customHeightMm <= CUSTOM_PAGE_MAX_MM;
    if (!widthOk || !heightOk) {
      issues.push({
        level: "error",
        message: L(
          `Custom page width and height must be between ${CUSTOM_PAGE_MIN_MM} and ${CUSTOM_PAGE_MAX_MM} mm (currently ${String(s.customWidthMm)} mm × ${String(s.customHeightMm)} mm)`,
          `自定义页面尺寸须在 ${CUSTOM_PAGE_MIN_MM}–${CUSTOM_PAGE_MAX_MM} mm 之间（当前宽 ${String(s.customWidthMm)} mm、高 ${String(s.customHeightMm)} mm）`,
        ),
      });
    }
  }

  // Margin presets ignore the four custom fields, so only the *effective*
  // margins are checked here.
  const marginEntries: Array<{ en: string; zh: string; value: number }> = [
    { en: "Top", zh: "上", value: m.top },
    { en: "Bottom", zh: "下", value: m.bottom },
    { en: "Left", zh: "左", value: m.left },
    { en: "Right", zh: "右", value: m.right },
  ];
  const invalidMargins = marginEntries.filter(({ value }) => !Number.isFinite(value));
  if (invalidMargins.length > 0) {
    const enList = invalidMargins
      .map(({ en, value }) => `${en} margin ${String(value)} mm`)
      .join(", ");
    const zhList = invalidMargins.map(({ zh, value }) => `${zh}边距 ${String(value)} mm`).join("、");
    issues.push({
      level: "error",
      message: L(
        `Invalid margin values (${enList}). Check the margin settings.`,
        `页边距数值无效（${zhList}），请检查边距设置`,
      ),
    });
  }

  const negativeMargins = marginEntries.filter(
    ({ value }) => Number.isFinite(value) && value < 0,
  );
  if (negativeMargins.length > 0) {
    const enList = negativeMargins.map(({ en, value }) => `${en} margin ${value} mm`).join(", ");
    const zhList = negativeMargins.map(({ zh, value }) => `${zh}边距 ${value} mm`).join("、");
    issues.push({
      level: "error",
      message: L(
        `Margins cannot be negative (${enList}).`,
        `页边距不能为负数（${zhList}）`,
      ),
    });
  }

  // With unusable margin numbers the content-size maths below would only
  // produce misleading NaN/Infinity messages, so skip it in that case.
  if (invalidMargins.length === 0) {
    const contentW = page.w - m.left - m.right;
    const contentH = page.h - m.top - m.bottom;

    if (contentW <= 5) {
      issues.push({
        level: "error",
        message: L(
          `Left and right margins total ${(m.left + m.right).toFixed(1)} mm, which exceeds the page width of ${page.w.toFixed(1)} mm; no room remains for content`,
          `左右边距合计 ${(m.left + m.right).toFixed(1)} mm，已超出页宽 ${page.w.toFixed(1)} mm，正文没有可用宽度`,
        ),
      });
    } else if (contentW < 40) {
      issues.push({
        level: "warn",
        message: L(
          `Only ${contentW.toFixed(1)} mm of content width remains; tables and code blocks may overflow`,
          `正文宽度只剩 ${contentW.toFixed(1)} mm，表格与代码块可能严重溢出`,
        ),
      });
    }

    if (contentH <= 5) {
      issues.push({
        level: "error",
        message: L(
          `Top and bottom margins total ${(m.top + m.bottom).toFixed(1)} mm, which exceeds the page height of ${page.h.toFixed(1)} mm; no room remains for content`,
          `上下边距合计 ${(m.top + m.bottom).toFixed(1)} mm，已超出页高 ${page.h.toFixed(1)} mm，正文没有可用高度`,
        ),
      });
    } else if (contentH < 40) {
      issues.push({
        level: "warn",
        message: L(
          `Only ${contentH.toFixed(1)} mm of content height remains; very little fits on each page`,
          `正文高度只剩 ${contentH.toFixed(1)} mm，每页内容会非常少`,
        ),
      });
    }
  }

  if (page.w < 60 || page.h < 60) {
    issues.push({
      level: "warn",
      message: L(
        "The page is smaller than 60 mm; the exported result may be hard to read",
        "页面尺寸小于 60 mm，导出结果可能难以阅读",
      ),
    });
  }

  return issues;
}
