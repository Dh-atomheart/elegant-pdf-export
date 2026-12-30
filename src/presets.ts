import { getMediaMaxHeightPx, type PdfExportSettings, type StylePresetKey } from "./settings";

interface PresetVars {
  font: string;
  bodySize: string;
  lineHeight: string;
  h1: string;
  h2: string;
  h3: string;
  paragraphGap: string;
}

const PRESETS: Record<StylePresetKey, PresetVars> = {
  minimal: {
    font: '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodySize: "10.5pt",
    lineHeight: "1.6",
    h1: "1.7",
    h2: "1.3",
    h3: "1.12",
    paragraphGap: "0.6em",
  },
  academic: {
    font: 'Georgia, "Times New Roman", "Songti SC", "SimSun", serif',
    bodySize: "11pt",
    lineHeight: "1.75",
    h1: "1.7",
    h2: "1.25",
    h3: "1.1",
    paragraphGap: "0.85em",
  },
  modern: {
    font: '"Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    bodySize: "10pt",
    lineHeight: "1.55",
    h1: "1.9",
    h2: "1.35",
    h3: "1.12",
    paragraphGap: "0.55em",
  },
};

export const PRESET_LABELS: Record<StylePresetKey, string> = {
  minimal: "Minimal",
  academic: "Academic",
  modern: "Modern",
};

/** Chinese display names; the modal picks one set according to Obsidian's language. */
export const PRESET_LABELS_ZH: Record<StylePresetKey, string> = {
  minimal: "极简",
  academic: "学术",
  modern: "现代",
};

export const PRESET_KEYS: StylePresetKey[] = ["minimal", "academic", "modern"];

/**
 * CSS injected into both the preview sheet and the hidden print webview.
 * Keep this the single source of truth so preview and PDF stay in sync.
 */
export function buildPrintCss(settings: PdfExportSettings): string {
  const p = PRESETS[settings.preset];
  // Media (images, diagrams, video) must fit on a single page together with the
  // heading above it: Chromium would otherwise split or clip anything taller
  // than the content box and orphan the heading on the previous page.
  const maxMediaHeight = getMediaMaxHeightPx(settings);
  return `
:root {
  --bp-font: ${p.font};
  --bp-body: ${p.bodySize};
  --bp-lh: ${p.lineHeight};
  --bp-h1: ${p.h1};
  --bp-h2: ${p.h2};
  --bp-h3: ${p.h3};
  --bp-pgap: ${p.paragraphGap};
  --bp-ink: #1f2328;
  --bp-muted: #6b7280;
  --bp-rule: #dcdfe4;
}

html, body { margin: 0; padding: 0; background: #fff; }

.bp-document {
  font-family: var(--bp-font);
  font-size: var(--bp-body);
  line-height: var(--bp-lh);
  color: var(--bp-ink);
  -webkit-font-smoothing: antialiased;
  overflow-wrap: break-word;
  word-break: normal;
}

.bp-document.markdown-preview-view,
.bp-document.bp-print-root {
  padding: 0 !important;
  margin: 0 !important;
  height: auto !important;
  max-height: none !important;
  max-width: none !important;
  overflow: visible !important;
}

.bp-document h1,
.bp-document h2,
.bp-document h3,
.bp-document h4,
.bp-document h5,
.bp-document h6 {
  font-family: var(--bp-font);
  font-weight: 700;
  line-height: 1.25;
  color: #111827;
  break-after: avoid-page;
  page-break-after: avoid;
  margin: 1.1em 0 0.45em;
}

.bp-document h1 { font-size: calc(var(--bp-body) * var(--bp-h1)); margin-top: 0; }
.bp-document h2 { font-size: calc(var(--bp-body) * var(--bp-h2)); }
.bp-document h3 { font-size: calc(var(--bp-body) * var(--bp-h3)); }
.bp-document h4,
.bp-document h5,
.bp-document h6 { font-size: var(--bp-body); }

.bp-document p { margin: 0 0 var(--bp-pgap); }
.bp-document ul,
.bp-document ol { margin: 0 0 var(--bp-pgap); padding-left: 1.4em; }
.bp-document li { margin: 0.15em 0; }

.bp-document a { color: inherit; text-decoration: none; }

.bp-document blockquote {
  margin: 0.8em 0;
  padding: 0.2em 0 0.2em 1em;
  border-left: 3px solid var(--bp-rule);
  color: var(--bp-muted);
}

.bp-document code {
  font-family: "SFMono-Regular", "JetBrains Mono", Consolas, "Liberation Mono", monospace;
  font-size: 0.88em;
  background: #f2f3f5;
  border-radius: 4px;
  padding: 0.1em 0.35em;
}

.bp-document pre {
  background: #f6f7f9;
  border: 1px solid var(--bp-rule);
  border-radius: 8px;
  padding: 0.75em 0.9em;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
  break-inside: avoid;
  page-break-inside: avoid;
}

.bp-document pre code {
  background: transparent;
  padding: 0;
  font-size: 0.85em;
  line-height: 1.5;
}

.bp-document table {
  border-collapse: collapse;
  width: 100%;
  margin: 0.9em 0;
  font-size: 0.95em;
}

.bp-document th,
.bp-document td {
  border: 1px solid var(--bp-rule);
  padding: 0.35em 0.6em;
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
  word-break: break-word;
}

/* Shrink levels for tables that overflow the content width. The modal picks a
   level after measuring scrollWidth against the available width. */
.bp-document table.bp-shrink-1 { font-size: 0.87em; }
.bp-document table.bp-shrink-2 { font-size: 0.80em; }
.bp-document table.bp-shrink-3 { font-size: 0.72em; }

/* Header cells: Obsidian's alternating-column rule
   (.markdown-rendered thead tr > th:nth-child(2n+2)) outranks a plain
   ".bp-document th" background, which made odd header cells grey and even ones
   transparent. Force one background for every header cell. */
.bp-document th { font-weight: 600; }
.bp-document thead > tr > th { background-color: #f4f5f7 !important; }

.bp-document img,
.bp-document video,
.bp-document canvas {
  max-width: 100%;
  max-height: ${maxMediaHeight}px;
  height: auto;
  object-fit: contain;
}

/* Mermaid / MathJax / inline SVG: same one-page guarantee. */
.bp-document svg {
  max-width: 100%;
  max-height: ${maxMediaHeight}px;
}

.bp-document hr { border: none; border-top: 1px solid var(--bp-rule); margin: 1.4em 0; }

.bp-document .__title__ { margin-bottom: 0.8em; }

/* Mermaid containers */
.bp-document .mermaid,
.bp-document .block-language-mermaid,
.bp-document [data-processed="true"] {
  margin: 1em 0;
  break-inside: avoid;
  page-break-inside: avoid;
  position: relative;
  text-align: center;
}

.bp-document .mermaid svg,
.bp-document .block-language-mermaid svg,
.bp-document [data-processed="true"] svg {
  display: block;
  margin: 0 auto;
  max-width: 100%;
}

/* Callouts: Obsidian prints folded callouts expanded, so mirror that in the
   preview (and belt-and-braces in print) and drop the non-interactive fold
   arrow. Without this a folded callout block would print as a title-only box. */
.bp-document .callout .callout-content { display: block !important; }
.bp-document .callout .callout-fold { display: none !important; }

/* Callouts are drawn on white paper. In a dark app theme Obsidian sets
   --callout-blend-mode to "lighten", which blends the whole callout to white
   and makes it invisible in the preview. The PDF always uses the light theme,
   so force normal blending here as well. */
.bp-document .callout { mix-blend-mode: normal !important; }

/* Invisible anchor used for bookmark positions */
.bp-anchor {
  display: inline-block;
  width: 1px;
  height: 1em;
  vertical-align: baseline;
  overflow: hidden;
  pointer-events: none;
}

.bp-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  font-family: var(--bp-font);
  font-size: 8px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 8px;
  color: #fff;
  background: rgba(124, 92, 255, 0.9);
  pointer-events: none;
}

/* Print-only helpers */
@media print {
  .bp-document { orphans: 3; widows: 3; }
  .bp-document h1,
  .bp-document h2,
  .bp-document h3,
  .bp-document h4,
  .bp-document h5,
  .bp-document h6 { break-after: avoid; }
  .bp-document table { break-inside: auto; }
  .bp-document tr { break-inside: avoid; }
  /* Code blocks taller than half a page may break across pages instead of
     leaving the previous page half empty. The modal adds this class after
     measuring the block. */
  .bp-document .bp-long-block {
    break-inside: auto !important;
    page-break-inside: auto !important;
  }
}

/* ---- Paginated preview --------------------------------------------- */

/* Margin-collapse consistency: the measuring clone and the preview page
   documents carry .bp-doc, so both establish a block formatting context and
   keep child margins inside the measured box. The print document has no
   .bp-doc and keeps Chromium's normal margin flow. */
.bp-document.bp-doc { display: flow-root; }

/* A preview page clips its content, so the page document must not add spacing
   of its own and its first block must not collapse a top margin out of the
   box — otherwise the measured page height would not match what is drawn.
   (The measuring clone keeps the real margins: see .bp-measure-doc.) */
.bp-doc:not(.bp-measure-doc) > :first-child { margin-top: 0 !important; }

/* ---- Print safety net ---------------------------------------------- */

/* Obsidian's app.css hides every direct body child that does not carry the
   "print" class during printing:
       @media print { body > :not(.print) { display: none !important } }
   The export document is wrapped in .print (see print.ts); this rule makes
   the wrapper win even if an older/newer build uses a different selector,
   because it is more specific and comes later in the cascade. */
@media print {
  html,
  body {
    margin: 0 !important;
    padding: 0 !important;
    height: auto !important;
    overflow: visible !important;
    contain: initial !important;
    background: #ffffff !important;
  }

  /* The print document is body > .print.bp-print-root > .markdown-preview-view
     so that Obsidian's own print rules (folded callouts, embed overflow,
     external links, color adjust) match again. */
  body > .print.bp-print-root {
    display: block !important;
    position: static !important;
    inset: auto !important;
    width: auto !important;
    height: auto !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: visible !important;
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
`;
}
