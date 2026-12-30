/* Verification for the 0.4.0 CSS layer: modal chrome in styles.css and the
   shared preview/print document CSS from src/presets.ts. */
const fs = require("fs");
const path = require("path");
const { DEFAULT_SETTINGS } = require("./settings.js");
const { buildPrintCss } = require("./presets.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message);
  }
};

const css = buildPrintCss(DEFAULT_SETTINGS);
const styles = fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8");

/** Body of the brace block that opens at openIndex (nesting aware). */
const braceBody = (text, openIndex) => {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex + 1, i);
    }
  }
  return null;
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Body of a rule whose selector list starts on its own line. */
const ruleBody = (text, selector) => {
  const re = new RegExp("(?:^|\\n)[ \\t]*" + escapeRe(selector) + " \\{");
  const match = re.exec(text);
  if (!match) return null;
  const open = text.indexOf("{", match.index + match[0].length - 1);
  return open < 0 ? null : braceBody(text, open);
};

/** Remove every @media print { ... } block so print-only rules can be excluded. */
const stripPrintMedia = (text) => {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const idx = text.indexOf("@media print", i);
    if (idx < 0) {
      out += text.slice(i);
      break;
    }
    out += text.slice(i, idx);
    const open = text.indexOf("{", idx);
    if (open < 0) break;
    const body = braceBody(text, open);
    if (body === null) break;
    i = open + body.length + 2;
    while (i < text.length && (text[i] === "\n" || text[i] === "\r")) i += 1;
  }
  return out;
};

const withoutPrint = stripPrintMedia(css);

/* ------------------------------------------------- document CSS (presets) */

check(css.includes(".bp-document.bp-doc"), "document CSS contains the .bp-doc BFC rule", true);
check(
  /\.bp-document\.bp-doc\s*\{\s*display:\s*flow-root;\s*\}/.test(withoutPrint),
  "flow-root rule sits outside @media print",
  true,
);
const flowRootRe = /\.bp-document\.bp-doc\s*\{\s*display:\s*flow-root;\s*\}/g;
const flowRootTotal = (css.match(flowRootRe) || []).length;
const flowRootOutsidePrint = (withoutPrint.match(flowRootRe) || []).length;
check(
  flowRootTotal === 1 && flowRootOutsidePrint === 1,
  "flow-root rule appears exactly once and never inside @media print",
  { total: flowRootTotal, outsidePrint: flowRootOutsidePrint },
);

const shrinkLevels = [
  [1, "0.87em"],
  [2, "0.80em"],
  [3, "0.72em"],
];
for (const [level, size] of shrinkLevels) {
  const body = ruleBody(withoutPrint, ".bp-document table.bp-shrink-" + level);
  check(
    body !== null && body.replace(/\s+/g, " ").trim() === "font-size: " + size + ";",
    "table shrink level " + level + " sets font-size " + size,
    body,
  );
}

const cellMatch = /\.bp-document th,\s*\.bp-document td \{([^}]*)\}/.exec(withoutPrint);
const cellBody = (cellMatch ? cellMatch[1] : "").replace(/\s+/g, " ");
check(cellMatch !== null, "table cell rule exists", cellBody);
check(/overflow-wrap:\s*anywhere;/.test(cellBody), "table cells use overflow-wrap: anywhere", cellBody);
check(/word-break:\s*break-word;/.test(cellBody), "table cells keep word-break: break-word", cellBody);
for (const prop of ["border:", "padding:", "text-align: left;", "vertical-align: top;"]) {
  check(cellBody.includes(prop), "table cell rule keeps " + prop, cellBody);
}

/* Rules from 0.2.x/0.3.0 that must survive the additions. */
check(
  withoutPrint.includes(".bp-doc:not(.bp-measure-doc) > :first-child { margin-top: 0 !important; }"),
  "first-child margin rule is kept",
  true,
);
check(withoutPrint.includes(".bp-anchor {"), "bookmark anchor rule is kept", true);
check(withoutPrint.includes(".bp-badge {"), "badge rule is kept", true);
check([...withoutPrint.matchAll(/\.bp-document table\.bp-shrink-/g)].length === 3, "exactly three shrink rules are emitted", true);

/* Template-literal safety: no backtick may appear in the generated CSS. */
check(!css.includes(String.fromCharCode(96)), "generated CSS contains no backtick", true);

let depth = 0;
let minDepth = 0;
for (const ch of css) {
  if (ch === "{") depth += 1;
  else if (ch === "}") {
    depth -= 1;
    minDepth = Math.min(minDepth, depth);
  }
}
check(depth === 0 && minDepth === 0, "generated document CSS braces are balanced", { depth, minDepth });

/* ---------------------------------------------------- styles.css: layout */

const layout = ruleBody(styles, ".bp-layout");
check(layout !== null && /height:\s*min\(72vh, 720px\);/.test(layout), ".bp-layout height is min(72vh, 720px)", layout);
check(layout !== null && /min-height:\s*0;/.test(layout), ".bp-layout keeps min-height: 0", layout);

const pages = ruleBody(styles, ".bp-pages");
check(pages !== null && /align-items:\s*flex-start;/.test(pages), ".bp-pages uses flex-start (overflow-safe)", pages);
check(pages !== null && !/align-items:\s*center/.test(pages), ".bp-pages does not use align-items: center", pages);
check(pages !== null && /gap:\s*20px;/.test(pages), ".bp-pages gap is 20px", pages);

const page = ruleBody(styles, ".bp-page");
check(page !== null && /margin:\s*0 auto;/.test(page), ".bp-page uses margin: 0 auto", page);

const preview = ruleBody(styles, ".bp-preview");
check(
  preview !== null &&
    /overflow:\s*auto;/.test(preview) &&
    /overscroll-behavior:\s*contain;/.test(preview) &&
    /padding:\s*18px;/.test(preview),
  ".bp-preview keeps auto overflow, 18px padding and contains overscroll",
  preview,
);

const previewFocus = ruleBody(styles, ".bp-preview:focus-visible");
check(
  previewFocus !== null &&
    /outline:\s*2px solid var\(--interactive-accent\);/.test(previewFocus) &&
    /outline-offset:\s*-2px;/.test(previewFocus),
  ".bp-preview has an inset focus-visible outline",
  previewFocus,
);

const previewWrap = ruleBody(styles, ".bp-preview-wrap");
check(
  previewWrap !== null && /position:\s*relative;/.test(previewWrap) && /min-width:\s*0;/.test(previewWrap),
  ".bp-preview-wrap is the relative, shrinkable preview container",
  previewWrap,
);

const modalContent = ruleBody(styles, ".bp-modal .modal-content");
check(
  modalContent !== null && /padding:\s*0;/.test(modalContent) && /overflow:\s*auto;/.test(modalContent),
  ".bp-modal .modal-content scrolls on short windows",
  modalContent,
);

/* ---------------------------------------------------- styles.css: toolbar */

const toolbar = ruleBody(styles, ".bp-toolbar");
const toolbarChecks = [
  /display:\s*flex;/,
  /align-items:\s*center;/,
  /flex-wrap:\s*wrap;/,
  /gap:\s*8px;/,
  /padding:\s*8px 12px;/,
  /background:\s*var\(--background-secondary\);/,
  /border-bottom:\s*1px solid var\(--background-modifier-border\);/,
  /flex:\s*0 0 auto;/,
  /font-size:\s*12px;/,
];
check(
  toolbar !== null && toolbarChecks.every((re) => re.test(toolbar)),
  ".bp-toolbar is a wrapping flex bar with the agreed spacing and colours",
  toolbar,
);

const toolbarGroup = ruleBody(styles, ".bp-toolbar-group");
check(
  toolbarGroup !== null && /display:\s*flex;/.test(toolbarGroup) && /gap:\s*4px;/.test(toolbarGroup),
  ".bp-toolbar-group groups controls 4px apart",
  toolbarGroup,
);

const toolbarSpacer = ruleBody(styles, ".bp-toolbar-spacer");
check(toolbarSpacer !== null && /margin-left:\s*auto;/.test(toolbarSpacer), ".bp-toolbar-spacer pushes trailing controls right", toolbarSpacer);

check(
  styles.includes(".bp-toolbar button,") && styles.includes(".bp-toolbar-btn {"),
  "toolbar buttons are covered by both .bp-toolbar button and .bp-toolbar-btn",
  true,
);
const toolbarButton = ruleBody(styles, ".bp-toolbar-btn");
check(
  toolbarButton !== null &&
    /height:\s*26px;/.test(toolbarButton) &&
    /padding:\s*2px 8px;/.test(toolbarButton) &&
    /cursor:\s*pointer;/.test(toolbarButton),
  "toolbar buttons are compact 26px buttons",
  toolbarButton,
);
const toolbarDisabled = ruleBody(styles, ".bp-toolbar-btn.is-disabled");
check(
  toolbarDisabled !== null && /opacity:\s*0\.45;/.test(toolbarDisabled) && /cursor:\s*default;/.test(toolbarDisabled),
  "disabled toolbar buttons fade and lose the pointer cursor",
  toolbarDisabled,
);
check(styles.includes(".bp-toolbar button:disabled,") && styles.includes(".bp-toolbar-btn:disabled,"), "native :disabled buttons share the toolbar disabled style", true);
const toolbarActive = ruleBody(styles, ".bp-toolbar-btn.is-active");
check(
  toolbarActive !== null &&
    /background:\s*var\(--interactive-accent\);/.test(toolbarActive) &&
    /color:\s*var\(--text-on-accent\);/.test(toolbarActive),
  "active toolbar buttons use the accent background with contrasting text",
  toolbarActive,
);
check(
  styles.includes(".bp-toolbar button:focus-visible,") &&
    styles.includes(".bp-toolbar-btn:focus-visible,"),
  "toolbar buttons have a focus-visible outline",
  true,
);

const toolbarLabel = ruleBody(styles, ".bp-toolbar-label");
check(
  toolbarLabel !== null &&
    /color:\s*var\(--text-muted\);/.test(toolbarLabel) &&
    /font-variant-numeric:\s*tabular-nums;/.test(toolbarLabel),
  ".bp-toolbar-label is muted with tabular numbers",
  toolbarLabel,
);

const pageInput = ruleBody(styles, ".bp-page-input");
check(
  pageInput !== null &&
    /width:\s*46px;/.test(pageInput) &&
    /height:\s*26px;/.test(pageInput) &&
    /text-align:\s*center;/.test(pageInput),
  ".bp-page-input is a 46px centred numeric field",
  pageInput,
);

/* ---------------------------------------------- styles.css: page chrome */

const chrome = ruleBody(styles, ".bp-page-chrome");
check(
  chrome !== null &&
    /position:\s*absolute;/.test(chrome) &&
    /inset:\s*0;/.test(chrome) &&
    /pointer-events:\s*none;/.test(chrome) &&
    /font-size:\s*9px;/.test(chrome),
  ".bp-page-chrome overlays the sheet without intercepting pointer events",
  chrome,
);

const chromeHeader = ruleBody(styles, ".bp-chrome-header");
check(
  chromeHeader !== null &&
    /position:\s*absolute;/.test(chromeHeader) &&
    /top:\s*4px;/.test(chromeHeader) &&
    /left:\s*8mm;/.test(chromeHeader) &&
    /right:\s*8mm;/.test(chromeHeader) &&
    /display:\s*flex;/.test(chromeHeader) &&
    /justify-content:\s*space-between;/.test(chromeHeader) &&
    /white-space:\s*nowrap;/.test(chromeHeader) &&
    /overflow:\s*hidden;/.test(chromeHeader),
  ".bp-chrome-header is a non-wrapping two-ended row",
  chromeHeader,
);

const chromeFooter = ruleBody(styles, ".bp-chrome-footer");
check(
  chromeFooter !== null &&
    /position:\s*absolute;/.test(chromeFooter) &&
    /bottom:\s*4px;/.test(chromeFooter) &&
    /text-align:\s*right;/.test(chromeFooter),
  ".bp-chrome-footer is right-aligned at the page bottom",
  chromeFooter,
);

/* ------------------------------------- styles.css: validation and states */

const hintWarn = ruleBody(styles, ".bp-hint.is-warn");
check(
  hintWarn !== null && /color:\s*var\(--text-warning, #b7791f\);/.test(hintWarn),
  ".bp-hint.is-warn uses the warning colour",
  hintWarn,
);

const checkDisabled = ruleBody(styles, ".bp-check.is-disabled");
check(
  checkDisabled !== null && /opacity:\s*0\.5;/.test(checkDisabled) && /cursor:\s*default;/.test(checkDisabled),
  ".bp-check.is-disabled fades and loses the pointer cursor",
  checkDisabled,
);

const rowDisabled = /\.bp-row select:disabled,\s*\.bp-row input:disabled \{([^}]*)\}/.exec(styles);
check(
  rowDisabled !== null &&
    /opacity:\s*0\.55;/.test(rowDisabled[1]) &&
    /cursor:\s*not-allowed;/.test(rowDisabled[1]),
  "config selects and inputs show the disabled style",
  rowDisabled ? rowDisabled[1] : null,
);

const validation = ruleBody(styles, ".bp-validation");
check(
  validation !== null &&
    /margin-top:\s*8px;/.test(validation) &&
    /display:\s*flex;/.test(validation) &&
    /flex-direction:\s*column;/.test(validation) &&
    /gap:\s*4px;/.test(validation),
  ".bp-validation stacks items with 4px gaps",
  validation,
);

const validationItem = ruleBody(styles, ".bp-validation-item");
check(
  validationItem !== null &&
    /font-size:\s*11px;/.test(validationItem) &&
    /line-height:\s*1\.45;/.test(validationItem) &&
    /padding:\s*5px 8px;/.test(validationItem) &&
    /border-radius:\s*6px;/.test(validationItem),
  ".bp-validation-item has the agreed compact box",
  validationItem,
);

const validationError = ruleBody(styles, ".bp-validation-item.is-error");
check(
  validationError !== null &&
    /color:\s*var\(--text-error, #c0392b\);/.test(validationError) &&
    /background:\s*rgba\(192, 57, 43, 0\.1\);/.test(validationError),
  ".bp-validation-item.is-error uses the error colour and tint",
  validationError,
);

const validationWarn = ruleBody(styles, ".bp-validation-item.is-warn");
check(
  validationWarn !== null &&
    /color:\s*var\(--text-warning, #b7791f\);/.test(validationWarn) &&
    /background:\s*rgba\(183, 121, 31, 0\.12\);/.test(validationWarn),
  ".bp-validation-item.is-warn uses the warning colour and tint",
  validationWarn,
);

const resetButton = ruleBody(styles, ".bp-btn-reset");
check(
  resetButton !== null &&
    /border:\s*none;/.test(resetButton) &&
    /background:\s*transparent;/.test(resetButton) &&
    /color:\s*var\(--text-muted\);/.test(resetButton) &&
    /cursor:\s*pointer;/.test(resetButton) &&
    /font-size:\s*11px;/.test(resetButton) &&
    /padding:\s*0;/.test(resetButton),
  ".bp-btn-reset reads as a muted text-style button",
  resetButton,
);

const resetHover = ruleBody(styles, ".bp-btn-reset:hover");
check(resetHover !== null && /color:\s*var\(--text-accent\);/.test(resetHover), ".bp-btn-reset hover uses the accent colour", resetHover);

const errorActions = ruleBody(styles, ".bp-error-actions");
check(
  errorActions !== null &&
    /display:\s*flex;/.test(errorActions) &&
    /gap:\s*8px;/.test(errorActions) &&
    /margin-top:\s*8px;/.test(errorActions) &&
    /justify-content:\s*center;/.test(errorActions),
  ".bp-error-actions centres a gap-separated button row",
  errorActions,
);

const loadingBefore = ruleBody(styles, ".bp-loading::before");
check(
  loadingBefore !== null &&
    /content:\s*"";/.test(loadingBefore) &&
    /animation:\s*bp-spin/.test(loadingBefore),
  ".bp-loading draws an inline spinner via ::before",
  loadingBefore,
);
check(/@keyframes bp-spin\s*\{/.test(styles), "the spinner keyframes are defined", true);

const checkRow = ruleBody(styles, ".bp-check");
check(
  checkRow !== null && /display:\s*flex;/.test(checkRow) && /cursor:\s*pointer;/.test(checkRow),
  ".bp-check is a pointer flex label",
  checkRow,
);

const rowLabel = ruleBody(styles, ".bp-row > label");
check(rowLabel !== null && /cursor:\s*default;/.test(rowLabel), ".bp-row > label keeps the default cursor", rowLabel);

const footer = ruleBody(styles, ".bp-footer");
check(
  footer !== null && /display:\s*flex;/.test(footer) && /justify-content:\s*flex-end;/.test(footer),
  ".bp-footer right-aligns its buttons",
  footer,
);

/* --------------------------------------------- styles.css: responsive */

const mediaMatch = /@media \(max-width: 900px\) \{/.exec(styles);
check(mediaMatch !== null, "styles.css contains the max-width: 900px media query", true);
const mediaBody = mediaMatch ? braceBody(styles, mediaMatch.index + mediaMatch[0].length - 1) : "";
check(mediaBody !== null && mediaBody.length > 0, "responsive media query has a body", true);

const mediaLayout = mediaBody ? ruleBody(mediaBody, ".bp-layout") : null;
check(
  mediaLayout !== null &&
    /flex-direction:\s*column;/.test(mediaLayout) &&
    /height:\s*auto;/.test(mediaLayout) &&
    /max-height:\s*82vh;/.test(mediaLayout),
  "narrow layout stacks config above preview",
  mediaLayout,
);

const mediaConfig = mediaBody ? ruleBody(mediaBody, ".bp-config") : null;
check(
  mediaConfig !== null &&
    /width:\s*100%;/.test(mediaConfig) &&
    /flex:\s*0 0 auto;/.test(mediaConfig) &&
    /max-height:\s*38vh;/.test(mediaConfig) &&
    /border-right:\s*none;/.test(mediaConfig) &&
    /border-bottom:\s*1px solid var\(--background-modifier-border\);/.test(mediaConfig),
  "narrow config becomes a full-width top panel",
  mediaConfig,
);

const mediaWrap = mediaBody ? ruleBody(mediaBody, ".bp-preview-wrap") : null;
check(
  mediaWrap !== null && /min-height:\s*300px;/.test(mediaWrap) && /flex:\s*1 1 auto;/.test(mediaWrap),
  "narrow preview keeps a 300px minimum height",
  mediaWrap,
);

let sDepth = 0;
let sMin = 0;
for (const ch of styles) {
  if (ch === "{") sDepth += 1;
  else if (ch === "}") {
    sDepth -= 1;
    sMin = Math.min(sMin, sDepth);
  }
}
check(sDepth === 0 && sMin === 0, "styles.css braces are balanced", { depth: sDepth, minDepth: sMin });

if (failures > 0) {
  console.error(`\n${failures} ASSERTION(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("\nSTYLE TESTS PASSED");
}
