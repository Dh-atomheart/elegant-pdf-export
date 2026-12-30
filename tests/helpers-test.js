/* Verification for the 0.4.0 helper modules:
   settings normalisation / validation, preview view math, URL sanitising,
   vault-scoped image inlining and Mermaid badge cleanup. */
const fs = require("fs");
const os = require("os");
const path = require("path");

const {
  DEFAULT_SETTINGS,
  PAGE_SIZES_MM,
  normalizeSettings,
  validateSettings,
} = require("./settings.js");
const {
  VIEW_ZOOM_MIN,
  VIEW_ZOOM_MAX,
  VIEW_ZOOM_STEP,
  clampViewZoom,
  computeFitZoom,
  nextViewZoom,
  pageIndexAt,
  captureScrollAnchor,
  anchorScrollTop,
} = require("./preview-view.js");
const { isDangerousUrl, sanitizeForPrint } = require("./sanitize.js");
const { isPathInsideDirectory, inlineImages, fsPathFromResourceUrl } = require("./assets.js");
const { fitMermaid } = require("./scaler.js");
const { setUiLanguageForTesting } = require("./i18n.js");

// This file's historic assertions use the Chinese messages; i18n-test.js
// covers English detection and switching.
setUiLanguageForTesting("zh");

let failures = 0;
let checks = 0;

const check = (cond, message, actual) => {
  checks += 1;
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message);
  }
};

const errorsOf = (settings) => validateSettings(settings).filter((issue) => issue.level === "error");
const warnsOf = (settings) => validateSettings(settings).filter((issue) => issue.level === "warn");
const errorCount = (issues) => issues.filter((issue) => issue.level === "error").length;
const near = (a, b, tolerance = 1e-9) => Math.abs(a - b) <= tolerance;

/* ================================================================ settings */

check(
  DEFAULT_SETTINGS.openAfterExport === false,
  "openAfterExport defaults to false",
  DEFAULT_SETTINGS.openAfterExport,
);

/* ------------------------------------------------------ normalizeSettings */

check(
  JSON.stringify(normalizeSettings(null)) === JSON.stringify(DEFAULT_SETTINGS) &&
    JSON.stringify(normalizeSettings(undefined)) === JSON.stringify(DEFAULT_SETTINGS) &&
    JSON.stringify(normalizeSettings("not an object")) === JSON.stringify(DEFAULT_SETTINGS) &&
    JSON.stringify(normalizeSettings(42)) === JSON.stringify(DEFAULT_SETTINGS) &&
    JSON.stringify(normalizeSettings([])) === JSON.stringify(DEFAULT_SETTINGS),
  "non-plain-object input falls back to a complete default settings object",
  normalizeSettings(null),
);

check(
  JSON.stringify(normalizeSettings({})) === JSON.stringify(DEFAULT_SETTINGS),
  "an empty object produces the defaults",
  normalizeSettings({}),
);

check(
  normalizeSettings(DEFAULT_SETTINGS) !== DEFAULT_SETTINGS &&
    JSON.stringify(normalizeSettings(DEFAULT_SETTINGS)) === JSON.stringify(DEFAULT_SETTINGS),
  "normalizeSettings returns a fresh copy and does not mutate its input",
  normalizeSettings(DEFAULT_SETTINGS),
);

const validRaw = {
  scale: 1.25,
  mermaidFit: "percent",
  mermaidPercent: 80,
  pageSize: "A5",
  customWidthMm: 120,
  customHeightMm: 220,
  orientation: "landscape",
  marginPreset: "custom",
  marginTopMm: 5,
  marginBottomMm: 6,
  marginLeftMm: 7,
  marginRightMm: 8,
  preset: "modern",
  showTitle: false,
  showHeader: false,
  showFooter: false,
  bookmarks: false,
  metadata: false,
  openAfterExport: true,
};
const normalizedValid = normalizeSettings(validRaw);
check(
  Object.keys(validRaw).every((key) => normalizedValid[key] === validRaw[key]),
  "every valid field value is preserved",
  normalizedValid,
);

const invalidRaw = {
  scale: "1.2",
  mermaidPercent: "80",
  customWidthMm: "210",
  customHeightMm: null,
  marginTopMm: "5",
  marginBottomMm: [],
  marginLeftMm: {},
  marginRightMm: true,
  mermaidFit: "stretch",
  pageSize: "A3",
  orientation: "sideways",
  marginPreset: "wide",
  preset: "fancy",
  showTitle: "false",
  showHeader: 0,
  showFooter: 1,
  bookmarks: "yes",
  metadata: null,
  openAfterExport: "true",
};
const normalizedInvalid = normalizeSettings(invalidRaw);
check(
  Object.keys(DEFAULT_SETTINGS).every((key) => normalizedInvalid[key] === DEFAULT_SETTINGS[key]),
  "wrong types and unknown enum values fall back to defaults",
  normalizedInvalid,
);

const clampedLow = normalizeSettings({
  scale: 0.01,
  mermaidPercent: 5,
  customWidthMm: 1,
  customHeightMm: 1,
  marginTopMm: -10,
  marginBottomMm: -0.5,
  marginLeftMm: -100,
  marginRightMm: 0,
});
check(
  clampedLow.scale === 0.5 && clampedLow.mermaidPercent === 20,
  "scale and mermaid percent clamp up to their minimums",
  { scale: clampedLow.scale, mermaidPercent: clampedLow.mermaidPercent },
);
check(
  clampedLow.customWidthMm === 10 && clampedLow.customHeightMm === 10,
  "custom page sizes clamp up to 10 mm",
  { w: clampedLow.customWidthMm, h: clampedLow.customHeightMm },
);
check(
  clampedLow.marginTopMm === 0 &&
    clampedLow.marginBottomMm === 0 &&
    clampedLow.marginLeftMm === 0 &&
    clampedLow.marginRightMm === 0,
  "negative margins clamp up to 0",
  [
    clampedLow.marginTopMm,
    clampedLow.marginBottomMm,
    clampedLow.marginLeftMm,
    clampedLow.marginRightMm,
  ],
);

const clampedHigh = normalizeSettings({
  scale: 99,
  mermaidPercent: 9999,
  customWidthMm: 99999,
  customHeightMm: 5000,
  marginTopMm: 5000,
  marginBottomMm: 5000,
  marginLeftMm: 5000,
  marginRightMm: 5000,
});
check(
  clampedHigh.scale === 1.5 && clampedHigh.mermaidPercent === 200,
  "scale and mermaid percent clamp down to their maximums",
  { scale: clampedHigh.scale, mermaidPercent: clampedHigh.mermaidPercent },
);
check(
  clampedHigh.customWidthMm === 2000 && clampedHigh.customHeightMm === 2000,
  "custom page sizes clamp down to 2000 mm",
  { w: clampedHigh.customWidthMm, h: clampedHigh.customHeightMm },
);
check(
  clampedHigh.marginTopMm === 2000 &&
    clampedHigh.marginBottomMm === 2000 &&
    clampedHigh.marginLeftMm === 2000 &&
    clampedHigh.marginRightMm === 2000,
  "margins clamp down to 2000 mm",
  [
    clampedHigh.marginTopMm,
    clampedHigh.marginBottomMm,
    clampedHigh.marginLeftMm,
    clampedHigh.marginRightMm,
  ],
);

const nonFinite = normalizeSettings({
  scale: NaN,
  mermaidPercent: Infinity,
  customWidthMm: -Infinity,
  customHeightMm: NaN,
  marginTopMm: NaN,
  marginBottomMm: Infinity,
  marginLeftMm: -Infinity,
  marginRightMm: NaN,
});
check(
  nonFinite.scale === 1 && nonFinite.mermaidPercent === 100,
  "non-finite numbers fall back to defaults instead of being clamped",
  { scale: nonFinite.scale, mermaidPercent: nonFinite.mermaidPercent },
);
check(
  nonFinite.customWidthMm === 210 && nonFinite.customHeightMm === 297,
  "non-finite custom page sizes fall back to defaults",
  { w: nonFinite.customWidthMm, h: nonFinite.customHeightMm },
);
check(
  nonFinite.marginTopMm === 16 &&
    nonFinite.marginBottomMm === 16 &&
    nonFinite.marginLeftMm === 16 &&
    nonFinite.marginRightMm === 16,
  "non-finite margins fall back to defaults",
  [
    nonFinite.marginTopMm,
    nonFinite.marginBottomMm,
    nonFinite.marginLeftMm,
    nonFinite.marginRightMm,
  ],
);

const frozenRaw = Object.freeze({ scale: "oops", pageSize: "A3", marginLeftMm: -5 });
const frozenBefore = JSON.stringify(frozenRaw);
const frozenNorm = normalizeSettings(frozenRaw);
check(
  JSON.stringify(frozenRaw) === frozenBefore,
  "normalizeSettings does not mutate a frozen input object",
  frozenRaw,
);
check(
  frozenNorm.scale === 1 && frozenNorm.pageSize === "A4" && frozenNorm.marginLeftMm === 0,
  "each invalid field is normalized independently",
  { scale: frozenNorm.scale, pageSize: frozenNorm.pageSize, marginLeftMm: frozenNorm.marginLeftMm },
);

const allPageSizes = Object.keys(PAGE_SIZES_MM).concat("Custom");
check(
  allPageSizes.every((key) => normalizeSettings({ pageSize: key }).pageSize === key),
  "every built-in page size and Custom is accepted",
  allPageSizes,
);

const booleanKeys = [
  "showTitle",
  "showHeader",
  "showFooter",
  "bookmarks",
  "metadata",
  "openAfterExport",
];
const boolRaw = {};
for (const key of booleanKeys) boolRaw[key] = false;
const boolNorm = normalizeSettings(boolRaw);
check(
  booleanKeys.every((key) => boolNorm[key] === false),
  "all boolean flags are accepted and preserved",
  booleanKeys.map((key) => boolNorm[key]),
);
check(
  booleanKeys.every((key) => normalizeSettings({ [key]: "false" })[key] === DEFAULT_SETTINGS[key]),
  "non-boolean flags fall back to their defaults",
  booleanKeys.map((key) => normalizeSettings({ [key]: "false" })[key]),
);
check(
  ["default", "narrow", "none", "custom"].every(
    (value) => normalizeSettings({ marginPreset: value }).marginPreset === value,
  ),
  "all margin presets are accepted",
  true,
);
check(
  ["fit-width", "upscale", "percent", "original"].every(
    (value) => normalizeSettings({ mermaidFit: value }).mermaidFit === value,
  ),
  "all mermaid fit modes are accepted",
  true,
);
check(
  ["minimal", "academic", "modern"].every(
    (value) => normalizeSettings({ preset: value }).preset === value,
  ),
  "all style presets are accepted",
  true,
);
check(
  ["portrait", "landscape"].every(
    (value) => normalizeSettings({ orientation: value }).orientation === value,
  ),
  "both orientations are accepted",
  true,
);

/* -------------------------------------------------------- validateSettings */

check(
  errorsOf(DEFAULT_SETTINGS).length === 0 && warnsOf(DEFAULT_SETTINGS).length === 0,
  "defaults still validate with no errors and no warnings",
  validateSettings(DEFAULT_SETTINGS),
);

const unknownPage = validateSettings({ ...DEFAULT_SETTINGS, pageSize: "A3" });
check(
  unknownPage.length === 1 &&
    unknownPage[0].level === "error" &&
    unknownPage[0].message.includes("页面尺寸"),
  "an unknown page-size key is reported as an error instead of throwing",
  unknownPage,
);

const sideNameByKey = {
  marginTopMm: "上",
  marginBottomMm: "下",
  marginLeftMm: "左",
  marginRightMm: "右",
};
for (const key of Object.keys(sideNameByKey)) {
  const bad = { ...DEFAULT_SETTINGS, marginPreset: "custom", [key]: -4 };
  const list = validateSettings(bad);
  check(
    list.length === 1 &&
      list[0].level === "error" &&
      list[0].message.includes("负数") &&
      list[0].message.includes(sideNameByKey[key]),
    `negative ${key} yields one clearly-worded error naming the side`,
    list,
  );
}

const allNegative = {
  ...DEFAULT_SETTINGS,
  marginPreset: "custom",
  marginTopMm: -1,
  marginBottomMm: -2,
  marginLeftMm: -3,
  marginRightMm: -4,
};
check(
  errorsOf(allNegative).length >= 1,
  "several negative effective margins are refused",
  validateSettings(allNegative),
);

const ignoredNegative = { ...DEFAULT_SETTINGS, marginPreset: "default", marginLeftMm: -50 };
check(
  errorsOf(ignoredNegative).length === 0,
  "non-effective custom margin fields are ignored while a preset is active",
  validateSettings(ignoredNegative),
);

for (const badValue of [NaN, Infinity, -Infinity]) {
  const bad = { ...DEFAULT_SETTINGS, marginPreset: "custom", marginLeftMm: badValue };
  let thrown = null;
  let list = [];
  try {
    list = validateSettings(bad);
  } catch (error) {
    thrown = error;
  }
  check(
    thrown === null &&
      errorCount(list) >= 1 &&
      list.every((issue) => typeof issue.message === "string"),
    `a non-finite effective margin (${badValue}) is reported as an error without throwing`,
    list,
  );
}

const customOkMin = {
  ...DEFAULT_SETTINGS,
  pageSize: "Custom",
  marginPreset: "none",
  customWidthMm: 10,
  customHeightMm: 10,
};
check(
  errorsOf(customOkMin).length === 0,
  "a custom page at the 10 mm lower bound is allowed",
  validateSettings(customOkMin),
);

const customOkMax = {
  ...DEFAULT_SETTINGS,
  pageSize: "Custom",
  marginPreset: "none",
  customWidthMm: 2000,
  customHeightMm: 2000,
};
check(
  errorsOf(customOkMax).length === 0,
  "a custom page at the 2000 mm upper bound is allowed",
  validateSettings(customOkMax),
);

const customTooSmall = {
  ...DEFAULT_SETTINGS,
  pageSize: "Custom",
  marginPreset: "none",
  customWidthMm: 9,
  customHeightMm: 297,
};
check(
  errorsOf(customTooSmall).some(
    (issue) => issue.message.includes("10") && issue.message.includes("2000"),
  ),
  "a custom width below 10 mm is an error",
  validateSettings(customTooSmall),
);

const customTooLarge = {
  ...DEFAULT_SETTINGS,
  pageSize: "Custom",
  marginPreset: "none",
  customWidthMm: 210,
  customHeightMm: 2001,
};
check(
  errorsOf(customTooLarge).some(
    (issue) => issue.message.includes("10") && issue.message.includes("2000"),
  ),
  "a custom height above 2000 mm is an error",
  validateSettings(customTooLarge),
);

for (const [field, value] of [
  ["customWidthMm", NaN],
  ["customHeightMm", Infinity],
  ["customWidthMm", -Infinity],
  ["customHeightMm", "297"],
]) {
  const bad = { ...DEFAULT_SETTINGS, pageSize: "Custom", [field]: value };
  let thrown = null;
  let list = [];
  try {
    list = validateSettings(bad);
  } catch (error) {
    thrown = error;
  }
  check(
    thrown === null && errorCount(list) >= 1,
    `non-finite ${field} (${String(value)}) is reported without crashing`,
    list,
  );
}

check(
  validateSettings({ ...DEFAULT_SETTINGS, pageSize: "A5", customWidthMm: 99999, customHeightMm: 0 })
    .length === 0,
  "custom-size bounds are ignored for a built-in page size",
  validateSettings({ ...DEFAULT_SETTINGS, pageSize: "A5", customWidthMm: 99999, customHeightMm: 0 }),
);

/* Existing guard-test cases must keep their exact issue counts. */
const fat = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginLeftMm: 80,
  marginRightMm: 80,
};
check(
  errorsOf(fat).length === 1,
  "existing case: A5 with 160 mm of side margins still yields exactly one error",
  validateSettings(fat),
);
const narrow = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginLeftMm: 55,
  marginRightMm: 55,
};
check(
  errorsOf(narrow).length === 0 && warnsOf(narrow).length === 1,
  "existing case: A5 with 55 mm side margins still yields one warning and no errors",
  validateSettings(narrow),
);
const tiny = { ...DEFAULT_SETTINGS, pageSize: "Custom", customWidthMm: 50, customHeightMm: 50 };
check(
  errorsOf(tiny).length === 0 && warnsOf(tiny).length >= 1,
  "existing case: 50 mm custom paper still warns without errors",
  validateSettings(tiny),
);
const zero = { ...DEFAULT_SETTINGS, pageSize: "Custom", customWidthMm: 0, customHeightMm: 297 };
check(
  errorsOf(zero).length === 1,
  "existing case: zero-width custom paper still yields exactly one error",
  validateSettings(zero),
);

/* ============================================================ preview view */

check(
  VIEW_ZOOM_MIN === 0.35 && VIEW_ZOOM_MAX === 2 && VIEW_ZOOM_STEP === 0.1,
  "view zoom constants are 0.35 / 2 / 0.1",
  { min: VIEW_ZOOM_MIN, max: VIEW_ZOOM_MAX, step: VIEW_ZOOM_STEP },
);

check(clampViewZoom(1) === 1, "clampViewZoom keeps a value in range", clampViewZoom(1));
check(
  clampViewZoom(0.01) === VIEW_ZOOM_MIN,
  "clampViewZoom raises values below the minimum",
  clampViewZoom(0.01),
);
check(
  clampViewZoom(99) === VIEW_ZOOM_MAX,
  "clampViewZoom lowers values above the maximum",
  clampViewZoom(99),
);
check(
  clampViewZoom(NaN) === 1 && clampViewZoom(Infinity) === 1 && clampViewZoom(-Infinity) === 1,
  "clampViewZoom maps non-finite values to 1",
  [clampViewZoom(NaN), clampViewZoom(Infinity), clampViewZoom(-Infinity)],
);

check(
  computeFitZoom(800, 1000) === 0.8,
  "computeFitZoom scales down to the available width",
  computeFitZoom(800, 1000),
);
check(
  computeFitZoom(1400, 1000) === 1,
  "computeFitZoom never upscales above 100%",
  computeFitZoom(1400, 1000),
);
check(
  computeFitZoom(0, 1000) === 1 &&
    computeFitZoom(800, 0) === 1 &&
    computeFitZoom(NaN, 1000) === 1 &&
    computeFitZoom(800, Infinity) === 1 &&
    computeFitZoom(-5, 1000) === 1 &&
    computeFitZoom(800, -10) === 1,
  "computeFitZoom returns 1 for invalid or non-positive inputs",
  true,
);
check(
  computeFitZoom(200, 1000) === VIEW_ZOOM_MIN,
  "computeFitZoom clamps a very narrow pane to the minimum zoom",
  computeFitZoom(200, 1000),
);
check(
  computeFitZoom(350, 1000) === VIEW_ZOOM_MIN,
  "computeFitZoom keeps exactly the minimum when the pane is 0.35x the page",
  computeFitZoom(350, 1000),
);

check(nextViewZoom(1, 1) === 1.1, "nextViewZoom steps in by 0.1", nextViewZoom(1, 1));
check(nextViewZoom(1, -1) === 0.9, "nextViewZoom steps out by 0.1", nextViewZoom(1, -1));
check(
  nextViewZoom(1.1, 1) === 1.2 && nextViewZoom(0.7, -1) === 0.6,
  "nextViewZoom rounds to two decimals",
  [nextViewZoom(1.1, 1), nextViewZoom(0.7, -1)],
);
check(
  nextViewZoom(VIEW_ZOOM_MAX, 1) === VIEW_ZOOM_MAX,
  "nextViewZoom stops at the maximum",
  nextViewZoom(VIEW_ZOOM_MAX, 1),
);
check(
  nextViewZoom(VIEW_ZOOM_MIN, -1) === VIEW_ZOOM_MIN,
  "nextViewZoom stops at the minimum",
  nextViewZoom(VIEW_ZOOM_MIN, -1),
);
check(
  nextViewZoom(VIEW_ZOOM_MIN, 1) === 0.45,
  "nextViewZoom steps up cleanly from the minimum",
  nextViewZoom(VIEW_ZOOM_MIN, 1),
);
check(
  nextViewZoom(1.9, 1) === VIEW_ZOOM_MAX,
  "nextViewZoom clamps a step that would pass the maximum",
  nextViewZoom(1.9, 1),
);
check(
  nextViewZoom(NaN, 1) === 1.1,
  "nextViewZoom restarts from 100% for a non-finite current zoom",
  nextViewZoom(NaN, 1),
);

const pages = [
  { top: 0, height: 100 },
  { top: 100, height: 100 },
  { top: 200, height: 150 },
];
check(pageIndexAt(0, pages) === 0, "pageIndexAt at the first page top picks page 0", pageIndexAt(0, pages));
check(pageIndexAt(50, pages) === 0, "pageIndexAt inside page 0 picks page 0", pageIndexAt(50, pages));
check(
  pageIndexAt(100, pages) === 1,
  "pageIndexAt exactly at a boundary picks the following page",
  pageIndexAt(100, pages),
);
check(pageIndexAt(150, pages) === 1, "pageIndexAt inside page 1 picks page 1", pageIndexAt(150, pages));
check(
  pageIndexAt(200, pages) === 2,
  "pageIndexAt at the last boundary picks the last page",
  pageIndexAt(200, pages),
);
check(pageIndexAt(260, pages) === 2, "pageIndexAt inside the last page picks it", pageIndexAt(260, pages));
check(
  pageIndexAt(10000, pages) === 2,
  "pageIndexAt beyond the last page clamps to the last page",
  pageIndexAt(10000, pages),
);
check(pageIndexAt(-20, pages) === 0, "pageIndexAt clamps a negative position to page 0", pageIndexAt(-20, pages));
check(pageIndexAt(50, []) === 0, "pageIndexAt on an empty page list returns 0", pageIndexAt(50, []));
check(pageIndexAt(NaN, pages) === 0, "pageIndexAt returns 0 for a non-finite position", pageIndexAt(NaN, pages));
check(
  pageIndexAt(0, [{ top: 20, height: 100 }]) === 0,
  "pageIndexAt before the first page top falls back to page 0",
  pageIndexAt(0, [{ top: 20, height: 100 }]),
);

const roundTrip = (scrollTop) => anchorScrollTop(captureScrollAnchor(scrollTop, pages), pages);
check(near(roundTrip(50), 50), "anchor round-trip at the middle of page 0", roundTrip(50));
check(near(roundTrip(125), 125), "anchor round-trip at the middle of page 1", roundTrip(125));
check(near(roundTrip(260), 260), "anchor round-trip at the middle of page 2", roundTrip(260));
check(near(roundTrip(100), 100), "anchor round-trip exactly at a page boundary", roundTrip(100));
check(near(roundTrip(0), 0), "anchor round-trip at the top of the document", roundTrip(0));

const captured = captureScrollAnchor(150, pages);
check(
  captured.pageIndex === 1 && near(captured.fraction, 0.5),
  "captureScrollAnchor records the page index and in-page fraction",
  captured,
);
const beyondCapture = captureScrollAnchor(10000, pages);
check(
  beyondCapture.pageIndex === 2 && beyondCapture.fraction === 1,
  "captureScrollAnchor clamps a position past the last page to fraction 1",
  beyondCapture,
);
const beforeCapture = captureScrollAnchor(-10, pages);
check(
  beforeCapture.pageIndex === 0 && beforeCapture.fraction === 0,
  "captureScrollAnchor clamps a negative position to fraction 0",
  beforeCapture,
);
const emptyCapture = captureScrollAnchor(50, []);
check(
  emptyCapture.pageIndex === 0 && emptyCapture.fraction === 0,
  "captureScrollAnchor on an empty page list is { pageIndex: 0, fraction: 0 }",
  emptyCapture,
);
const nanCapture = captureScrollAnchor(NaN, pages);
check(
  nanCapture.pageIndex === 0 && nanCapture.fraction === 0,
  "captureScrollAnchor with a non-finite position is { pageIndex: 0, fraction: 0 }",
  nanCapture,
);
const zeroHeightCapture = captureScrollAnchor(50, [{ top: 0, height: 0 }]);
check(
  zeroHeightCapture.pageIndex === 0 && zeroHeightCapture.fraction === 0,
  "captureScrollAnchor rejects a zero-height page span",
  zeroHeightCapture,
);

check(
  anchorScrollTop({ pageIndex: 99, fraction: 0.5 }, pages) === 275,
  "anchorScrollTop clamps a too-large page index to the last page",
  anchorScrollTop({ pageIndex: 99, fraction: 0.5 }, pages),
);
check(
  anchorScrollTop({ pageIndex: -3, fraction: 0.5 }, pages) === 50,
  "anchorScrollTop clamps a negative page index to page 0",
  anchorScrollTop({ pageIndex: -3, fraction: 0.5 }, pages),
);
check(
  anchorScrollTop({ pageIndex: 1, fraction: 0.5 }, []) === 0,
  "anchorScrollTop on an empty page list returns 0",
  anchorScrollTop({ pageIndex: 1, fraction: 0.5 }, []),
);
check(
  anchorScrollTop({ pageIndex: 0, fraction: NaN }, pages) === 0,
  "anchorScrollTop treats a non-finite fraction as 0",
  anchorScrollTop({ pageIndex: 0, fraction: NaN }, pages),
);
check(
  anchorScrollTop({ pageIndex: 1, fraction: 2 }, pages) === 200,
  "anchorScrollTop clamps a fraction above 1 to the page bottom",
  anchorScrollTop({ pageIndex: 1, fraction: 2 }, pages),
);

/* ================================================================ sanitize */

const dangerousUrls = [
  "javascript:alert(1)",
  "JavaScript:alert(1)",
  "  javascript:alert(1)",
  "\tjava\nscript:alert(1)",
  "java\u0000script:alert(1)",
  "vbscript:msgbox(1)",
  "VBSCRIPT:msgbox(1)",
  "data:text/html,<script>alert(1)</script>",
  "DATA:TEXT/HTML;base64,PGh0bWw+",
  " \u0001data:text/html,x",
];
const missedDangerous = dangerousUrls.filter((url) => !isDangerousUrl(url));
check(
  missedDangerous.length === 0,
  "isDangerousUrl detects javascript:, vbscript: and any data:text/html payload",
  missedDangerous,
);

const safeUrls = [
  "https://example.com/a.png",
  "http://example.com/?next=javascript:alert(1)",
  "data:image/png;base64,AAAA",
  "data:text/plain,hello",
  "mailto:someone@example.com",
  "#anchor",
  "/relative/path.png",
  "",
  "   ",
  "javascriptx:alert(1)",
  "not a url",
];
const falsePositives = safeUrls.filter((url) => isDangerousUrl(url));
check(
  falsePositives.length === 0,
  "isDangerousUrl does not flag ordinary URLs, fragments or data images",
  falsePositives,
);
check(
  isDangerousUrl(" \u007f\u0080 javascript:alert(1)"),
  "isDangerousUrl strips DEL/C1 control characters before checking",
  isDangerousUrl(" \u007f\u0080 javascript:alert(1)"),
);

/* Node has no DOM, so the sanitizer must degrade to a no-op there. */
const rawHtml = '<p class="x" style="color:red">hi</p><script>alert(1)</script>';
check(
  typeof document === "undefined",
  "this Node test process has no DOM (so the next assertion is meaningful)",
  typeof document,
);
check(
  sanitizeForPrint(rawHtml) === rawHtml,
  "sanitizeForPrint returns its input unchanged when no DOM exists",
  sanitizeForPrint(rawHtml),
);

/* ================================================================== assets */

const rootDir = path.resolve("vault-root");
check(
  isPathInsideDirectory(rootDir, path.join(rootDir, "attachments", "a.png")),
  "a nested target is inside the directory",
  path.join(rootDir, "attachments", "a.png"),
);
check(
  isPathInsideDirectory(rootDir, path.join(rootDir, "a.png")),
  "a direct child is inside the directory",
  path.join(rootDir, "a.png"),
);
check(
  !isPathInsideDirectory(rootDir, rootDir),
  "the exact root directory is not a file inside itself",
  rootDir,
);
check(
  !isPathInsideDirectory(rootDir, rootDir + path.sep),
  "the root with a trailing separator is still not inside",
  rootDir + path.sep,
);
check(
  !isPathInsideDirectory(rootDir, path.join(rootDir, "..", "outside.png")),
  "a parent traversal is outside",
  path.join(rootDir, "..", "outside.png"),
);
check(
  !isPathInsideDirectory(rootDir, path.join(rootDir, "..", "vault-root-evil", "a.png")),
  "a sibling directory sharing the name prefix is outside",
  path.join(rootDir, "..", "vault-root-evil", "a.png"),
);
check(
  isPathInsideDirectory(rootDir, path.join(rootDir, "sub", "..", "a.png")),
  "an internal traversal that resolves back inside is accepted",
  path.join(rootDir, "sub", "..", "a.png"),
);
check(
  !isPathInsideDirectory(rootDir, path.join(rootDir, "sub", "..", "..", "outside.png")),
  "a nested traversal that escapes the root is outside",
  path.join(rootDir, "sub", "..", "..", "outside.png"),
);
check(
  !isPathInsideDirectory("", path.join(rootDir, "a.png")),
  "an empty root directory is rejected",
  true,
);
check(
  !isPathInsideDirectory(rootDir, ""),
  "an empty target path is rejected",
  true,
);

if (process.platform === "win32") {
  check(
    isPathInsideDirectory("C:\\Vault", "c:\\vault\\Attachments\\A.PNG"),
    "Windows paths compare case-insensitively",
    true,
  );
  check(
    !isPathInsideDirectory("C:\\Vault\\", "C:\\vault"),
    "the Windows root is not inside itself when casing/trailing slash differ",
    true,
  );
  check(
    !isPathInsideDirectory("C:\\Vault", "D:\\Vault\\a.png"),
    "a path on another drive is outside",
    true,
  );
  check(
    !isPathInsideDirectory("C:\\Vault", "C:\\Vault\\..\\Vault2\\a.png"),
    "a Windows .. traversal to a shared-prefix sibling is outside",
    true,
  );
} else {
  console.log("skip: Windows-specific path casing assertions (not win32)");
}

/* ------------------------------------------- inlineImages with a fake DOM */

async function testInlineImages() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bp-helpers-"));
  const vaultDir = path.join(tmpRoot, "vault");
  const outsideDir = path.join(tmpRoot, "outside");
  fs.mkdirSync(vaultDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 4, 5]);
  const insideFile = path.join(vaultDir, "inside.png");
  const outsideFile = path.join(outsideDir, "outside.png");
  fs.writeFileSync(insideFile, png);
  fs.writeFileSync(outsideFile, png);

  const toUrl = (file) =>
    process.platform === "win32"
      ? `app://test/${file.replace(/\\/g, "/")}`
      : `app://test${file}`;

  const makeImg = (src) => {
    const attributes = new Map([
      ["src", src],
      ["srcset", "x 1x"],
      ["loading", "lazy"],
    ]);
    return {
      getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
      setAttribute: (name, value) => attributes.set(name, value),
      removeAttribute: (name) => attributes.delete(name),
    };
  };
  const makeRoot = (images) => ({
    querySelectorAll: (selector) => (selector === "img" ? images : []),
  });

  try {
    if (fsPathFromResourceUrl(toUrl(insideFile)) !== insideFile) {
      console.log("skip: app:// resource URL round-trip is not supported on this platform");
      return;
    }

    /* Without vaultBasePath the legacy behaviour is preserved. */
    const legacyImg = makeImg(toUrl(insideFile));
    const legacy = await inlineImages(makeRoot([legacyImg]));
    check(
      legacy.total === 1 &&
        legacy.inlined === 1 &&
        legacy.failed === 0 &&
        legacy.skipped === 0 &&
        legacy.bytes === png.length,
      "without vaultBasePath a readable local image is inlined",
      legacy,
    );
    check(
      (legacyImg.getAttribute("src") || "").startsWith("data:image/png;base64,"),
      "an inlined image src becomes a data: URL",
      legacyImg.getAttribute("src"),
    );
    check(
      legacyImg.getAttribute("srcset") === null && legacyImg.getAttribute("loading") === null,
      "an inlined image drops its srcset and loading attributes",
      true,
    );

    /* With vaultBasePath, images outside the vault are skipped, not failed. */
    const insideImg = makeImg(toUrl(insideFile));
    const outsideImg = makeImg(toUrl(outsideFile));
    const scoped = await inlineImages(makeRoot([insideImg, outsideImg]), {
      vaultBasePath: vaultDir,
    });
    check(
      scoped.total === 2 &&
        scoped.inlined === 1 &&
        scoped.skipped === 1 &&
        scoped.failed === 0,
      "vault-scoped inlining skips an image outside the vault",
      scoped,
    );
    check(
      (insideImg.getAttribute("src") || "").startsWith("data:image/png;base64,"),
      "the image inside the vault is still inlined",
      insideImg.getAttribute("src"),
    );
    check(
      outsideImg.getAttribute("src") === toUrl(outsideFile),
      "the image outside the vault is left untouched",
      outsideImg.getAttribute("src"),
    );

    /* An encoded traversal must not smuggle a file from outside the vault. */
    const traversalUrl =
      process.platform === "win32"
        ? `app://test/${vaultDir.replace(/\\/g, "/")}/..%5Coutside/outside.png`
        : `app://test${vaultDir}/..%2Foutside/outside.png`;
    if (fsPathFromResourceUrl(traversalUrl)) {
      const traversalImg = makeImg(traversalUrl);
      const traversal = await inlineImages(makeRoot([traversalImg]), {
        vaultBasePath: vaultDir,
      });
      check(
        traversal.total === 1 &&
          traversal.inlined === 0 &&
          traversal.skipped === 1 &&
          traversal.failed === 0,
        "a decoded .. traversal outside the vault is skipped, not inlined",
        traversal,
      );
      check(
        traversalImg.getAttribute("src") === traversalUrl,
        "a traversal image src is left untouched",
        traversalImg.getAttribute("src"),
      );
    } else {
      console.log("skip: encoded traversal URL is not recognised by fsPathFromResourceUrl");
    }

    /* An empty vaultBasePath means "no scope limit", as before. */
    const emptyScopeImg = makeImg(toUrl(outsideFile));
    const emptyScope = await inlineImages(makeRoot([emptyScopeImg]), { vaultBasePath: "" });
    check(
      emptyScope.inlined === 1 && emptyScope.skipped === 0,
      "an empty vaultBasePath keeps the legacy unscoped behaviour",
      emptyScope,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

/* ============================================================ scaler badge */

function testScalerBadge() {
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, "document");
  const previousDocument = globalThis.document;
  const hadSvgElement = Object.prototype.hasOwnProperty.call(globalThis, "SVGElement");
  const previousSvgElement = globalThis.SVGElement;
  const badges = [];

  try {
    globalThis.SVGElement = class SVGElement {};
    globalThis.document = {
      createElement() {
        return {
          className: "",
          textContent: "",
          remove() {
            const index = badges.indexOf(this);
            if (index >= 0) badges.splice(index, 1);
          },
        };
      },
    };

    const box = {
      style: {},
      querySelector(selector) {
        if (selector === "svg") return svg;
        if (selector === ":scope > .bp-badge") return badges[0] ?? null;
        return null;
      },
      querySelectorAll(selector) {
        if (selector === ":scope > .bp-badge") return badges.slice();
        return [];
      },
      appendChild(node) {
        badges.push(node);
      },
    };
    const svg = {
      viewBox: { baseVal: { width: 100, height: 100 } },
      style: {},
      getAttribute() {
        return null;
      },
      getBoundingClientRect() {
        return { width: 100, height: 100 };
      },
      closest() {
        return box;
      },
    };
    const root = {
      querySelectorAll(selector) {
        return selector === ".mermaid, .block-language-mermaid, [data-processed='true']"
          ? [box]
          : [];
      },
    };

    fitMermaid(root, 50, "fit-width", 100, 0);
    check(
      badges.length === 1 && badges[0].textContent === "50%",
      "a scaled Mermaid diagram gets a 50% badge",
      badges.map((badge) => badge.textContent),
    );
    check(
      svg.style.width === "50px" && svg.style.height === "50px",
      "the scaled diagram keeps its aspect ratio",
      { width: svg.style.width, height: svg.style.height },
    );

    fitMermaid(root, 100, "fit-width", 100, 0);
    check(
      badges.length === 0,
      "returning to natural size removes the stale badge",
      badges.length,
    );
    check(
      svg.style.width === "100px" && svg.style.height === "100px",
      "natural-size fit pins the natural dimensions",
      { width: svg.style.width, height: svg.style.height },
    );

    fitMermaid(root, 50, "fit-width", 100, 0);
    check(badges.length === 1, "scaling again recreates the badge", badges.length);

    fitMermaid(root, 100, "original", 100, 0);
    check(
      badges.length === 0,
      "original mode removes a stale badge from a previous fit",
      badges.length,
    );
  } finally {
    if (hadDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
    if (hadSvgElement) globalThis.SVGElement = previousSvgElement;
    else delete globalThis.SVGElement;
  }
}

/* ==================================================================== run */

(async () => {
  await testInlineImages();
  testScalerBadge();

  if (failures > 0) {
    console.error(`\n${failures} of ${checks} ASSERTION(S) FAILED`);
    process.exitCode = 1;
  } else {
    console.log(`\nHELPERS TESTS PASSED (${checks} assertions)`);
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
