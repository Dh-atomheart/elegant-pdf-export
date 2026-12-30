/* Numeric verification of the layout model and the Mermaid width decision. */
const { getPageMm, getMarginsMm, getLayoutMetrics, DEFAULT_SETTINGS } = require("./settings.js");
const { computeTargetWidth } = require("./scaler.js");

const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", actual);
  } else {
    console.log("ok:", message, "=", actual);
  }
};

// A4 = 210 x 297 mm; 1 mm = 96/25.4 px.
const mmToPx = (mm) => (mm / 25.4) * 96;

// ---- Page size & orientation ----
const port = getPageMm({ ...DEFAULT_SETTINGS, orientation: "portrait" });
check(near(port.w, 210) && near(port.h, 297), "A4 portrait mm", JSON.stringify(port));

const land = getPageMm({ ...DEFAULT_SETTINGS, orientation: "landscape" });
check(near(land.w, 297) && near(land.h, 210), "A4 landscape swaps", JSON.stringify(land));

// ---- Margins ----
check(JSON.stringify(getMarginsMm({ ...DEFAULT_SETTINGS, marginPreset: "none" })) === '{"top":0,"bottom":0,"left":0,"right":0}', "no margins", JSON.stringify(getMarginsMm({ ...DEFAULT_SETTINGS, marginPreset: "none" })));

// ---- Layout metrics at scale 1 ----
const m1 = getLayoutMetrics({ ...DEFAULT_SETTINGS, scale: 1 });
const expectPageW = mmToPx(210);
const expectMargin = mmToPx(16);
const expectContentW = expectPageW - 2 * expectMargin;
check(near(m1.pageWpx, expectPageW), "page width px", m1.pageWpx);
check(near(m1.marginLeftPx, expectMargin), "margin px", m1.marginLeftPx);
check(near(m1.contentWpx, expectContentW), "content width px @1.0", m1.contentWpx);
check(near(m1.contentHpx, mmToPx(297) - 2 * expectMargin), "content height px @1.0", m1.contentHpx);

// ---- Scale shrinks the layout box (content gets bigger on paper) ----
const m12 = getLayoutMetrics({ ...DEFAULT_SETTINGS, scale: 1.2 });
check(near(m12.contentWpx, expectContentW / 1.2), "content width @1.2", m12.contentWpx);
check(near(m12.contentHpx, m1.contentHpx / 1.2), "content height @1.2", m12.contentHpx);

const m05 = getLayoutMetrics({ ...DEFAULT_SETTINGS, scale: 0.5 });
check(near(m05.contentWpx, expectContentW / 0.5), "content width @0.5", m05.contentWpx);

// ---- Scale clamping ----
const mHigh = getLayoutMetrics({ ...DEFAULT_SETTINGS, scale: 9 });
check(near(mHigh.scale, 1.5), "scale clamps to 1.5", mHigh.scale);
const mLow = getLayoutMetrics({ ...DEFAULT_SETTINGS, scale: 0.01 });
check(near(mLow.scale, 0.5), "scale clamps to 0.5", mLow.scale);

// ---- Mermaid target widths ----
check(computeTargetWidth(520, 700, "fit-width", 100) === 520, "fit-width keeps small diagram", 520);
check(computeTargetWidth(800, 700, "fit-width", 100) === 700, "fit-width shrinks wide diagram", 700);
check(computeTargetWidth(520, 700, "upscale", 100) === 700, "upscale fills width", 700);
check(computeTargetWidth(520, 700, "percent", 50) === 350, "percent 50%", 350);
check(computeTargetWidth(520, 700, "percent", 150) === 700, "percent >100% is capped to content width", 700);
check(computeTargetWidth(520, 700, "original", 100) === null, "original returns null", null);

console.log(failures === 0 ? "\nALL MATH CHECKS PASSED" : `\n${failures} MATH CHECK(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
