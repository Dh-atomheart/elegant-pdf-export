/* Verification for the pre-export settings guard. */
const { DEFAULT_SETTINGS, validateSettings } = require("./settings.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

const errors = (s) => validateSettings(s).filter((i) => i.level === "error");
const warns = (s) => validateSettings(s).filter((i) => i.level === "warn");

/* The shipped defaults must be exportable without complaints. */
check(errors(DEFAULT_SETTINGS).length === 0, "defaults have no errors", errors(DEFAULT_SETTINGS));
check(warns(DEFAULT_SETTINGS).length === 0, "defaults have no warnings", warns(DEFAULT_SETTINGS));

/* Margins wider than the paper: the content column would be negative. */
const fatMargins = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginLeftMm: 80,
  marginRightMm: 80,
};
check(errors(fatMargins).length === 1, "A5 with 160 mm of side margins is refused", errors(fatMargins));

const fatVertical = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginTopMm: 120,
  marginBottomMm: 120,
};
check(errors(fatVertical).length === 1, "margins taller than the page are refused", errors(fatVertical));

/* Exactly touching the edge leaves no room either. */
const exact = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginLeftMm: 74,
  marginRightMm: 74,
};
check(errors(exact).length === 1, "margins that add up to the page width are refused", errors(exact));

/* Degenerate custom size. */
const zero = { ...DEFAULT_SETTINGS, pageSize: "Custom", customWidthMm: 0, customHeightMm: 297 };
check(errors(zero).length === 1, "zero-width custom page is refused", errors(zero));

/* Narrow but usable: warning only, never blocking. */
const narrow = {
  ...DEFAULT_SETTINGS,
  pageSize: "A5",
  marginPreset: "custom",
  marginLeftMm: 55,
  marginRightMm: 55,
};
check(errors(narrow).length === 0, "55 mm side margins still export", errors(narrow));
check(warns(narrow).length === 1, "55 mm side margins warn about narrow columns", warns(narrow));

/* Tiny paper. */
const tiny = { ...DEFAULT_SETTINGS, pageSize: "Custom", customWidthMm: 50, customHeightMm: 50 };
check(errors(tiny).length === 0, "50 mm paper is allowed", errors(tiny));
check(warns(tiny).length >= 1, "50 mm paper warns", warns(tiny));

/* Landscape swaps the sides, so the same margins must still be fine. */
const landscape = { ...DEFAULT_SETTINGS, pageSize: "A5", orientation: "landscape" };
check(errors(landscape).length === 0, "landscape A5 is fine", errors(landscape));
check(
  Math.abs(
    validateSettings(landscape).length - validateSettings({ ...DEFAULT_SETTINGS, pageSize: "A5" }).length,
  ) === 0,
  "landscape does not introduce issues",
  validateSettings(landscape),
);

if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nGUARD TESTS PASSED");
}
