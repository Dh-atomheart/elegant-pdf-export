/* Verification for the 0.2.0 features: paper sizes, media height cap, image paths. */
const { getPageMm, getLayoutMetrics, getMediaMaxHeightPx, DEFAULT_SETTINGS } = require("./settings.js");
const { clampWidthToHeight } = require("./scaler.js");
const { fsPathFromResourceUrl } = require("./assets.js");
const { buildPrintCss } = require("./presets.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
const mmToPx = (mm) => (mm / 25.4) * 96;

/* ---------------------------------------------------------- paper sizes */

const b5 = getPageMm({ ...DEFAULT_SETTINGS, pageSize: "B5" });
check(near(b5.w, 176) && near(b5.h, 250), "B5 is 176 × 250 mm", b5);

const k16 = getPageMm({ ...DEFAULT_SETTINGS, pageSize: "16K" });
check(near(k16.w, 185) && near(k16.h, 260), "16K is 185 × 260 mm", k16);

const k32 = getPageMm({ ...DEFAULT_SETTINGS, pageSize: "32K" });
check(near(k32.w, 130) && near(k32.h, 184), "32K is 130 × 184 mm", k32);

const b5Landscape = getPageMm({ ...DEFAULT_SETTINGS, pageSize: "B5", orientation: "landscape" });
check(near(b5Landscape.w, 250) && near(b5Landscape.h, 176), "B5 landscape swaps sides", b5Landscape);

const b5Metrics = getLayoutMetrics({ ...DEFAULT_SETTINGS, pageSize: "B5" });
check(near(b5Metrics.pageWpx, mmToPx(176), 0.1), "B5 page width in px", b5Metrics.pageWpx);
check(
  near(b5Metrics.contentHpx, mmToPx(250) - 2 * mmToPx(16), 0.1),
  "B5 content height in px (16 mm margins)",
  b5Metrics.contentHpx,
);

/* -------------------------------------------------- media height clamp */

// A 800 × 2000 diagram at width 673 would be 1682 px tall: clamp to 900 px tall.
check(clampWidthToHeight(673, 800, 2000, 900) === 360, "clamps width to keep height under limit", clampWidthToHeight(673, 800, 2000, 900));
// A small diagram is untouched.
check(clampWidthToHeight(400, 800, 300, 900) === 400, "small media keeps its width", clampWidthToHeight(400, 800, 300, 900));
// No limit / invalid input keeps the width.
check(clampWidthToHeight(673, 800, 2000, 0) === 673, "zero limit keeps width", clampWidthToHeight(673, 800, 2000, 0));
check(clampWidthToHeight(673, 0, 0, 900) === 673, "unknown natural size keeps width", clampWidthToHeight(673, 0, 0, 900));

/* --------------------------------------------------- resource url parsing */

const winPath = fsPathFromResourceUrl("app://k3j4h5/C:/vault/attachments/a.png?1712345678901");
check(winPath === "C:\\vault\\attachments\\a.png", "windows resource URL becomes an fs path", winPath);

const encoded = fsPathFromResourceUrl("app://k3j4h5/C:/my%20vault/%E5%9B%BE%E7%89%87.png?1");
check(encoded === "C:\\my vault\\图片.png", "percent-encoded path is decoded", encoded);

const posix = fsPathFromResourceUrl("app://k3j4h5/Users/me/vault/a.png");
check(posix === "/Users/me/vault/a.png", "posix resource URL becomes an fs path", posix);

check(fsPathFromResourceUrl("app://obsidian.md/app.css") === null, "app bundle assets are not filesystem paths", null);
check(fsPathFromResourceUrl("https://example.com/a.png") === null, "remote URLs are skipped", null);
check(fsPathFromResourceUrl("data:image/png;base64,AAA") === null, "data URLs are skipped", null);
check(fsPathFromResourceUrl("app://") === null, "malformed URLs are skipped", null);
check(fsPathFromResourceUrl("./relative.png") === null, "relative paths are skipped", null);

/* ------------------------------------------------------------ print CSS */

const css = buildPrintCss(DEFAULT_SETTINGS);
const m = getLayoutMetrics(DEFAULT_SETTINGS);
const expectedMax = getMediaMaxHeightPx(DEFAULT_SETTINGS);

check(css.includes(`max-height: ${expectedMax}px`), "print css caps media at one page", expectedMax);
check(css.includes(".bp-long-block"), "print css contains the long-code-block rule", true);
check(css.includes(".callout .callout-content"), "print css expands folded callouts", true);
check(css.includes("body > .print.bp-print-root"), "print css targets the nested print root", true);
check(css.includes("thead > tr > th { background-color: #f4f5f7 !important"), "table header background is uniform", true);
check(css.includes(".callout { mix-blend-mode: normal !important"), "callouts blend normally on white paper", true);
check(css.includes("break-inside: auto !important"), "long code blocks may split across pages", true);

const a5css = buildPrintCss({ ...DEFAULT_SETTINGS, pageSize: "A5" });
const a5max = getMediaMaxHeightPx({ ...DEFAULT_SETTINGS, pageSize: "A5" });
check(a5css.includes(`max-height: ${a5max}px`), "media cap follows the selected page size (A5)", a5max);

let depth = 0;
let minDepth = 0;
for (const ch of css) {
  if (ch === "{") depth += 1;
  else if (ch === "}") {
    depth -= 1;
    minDepth = Math.min(minDepth, depth);
  }
}
check(depth === 0 && minDepth === 0, "generated css braces are balanced", { depth, minDepth });

if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nFEATURE TESTS PASSED");
}
