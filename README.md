# Elegant PDF Export

**English** · [简体中文](README.zh-CN.md)

A desktop Obsidian plugin for previewable, well-formatted PDF export with
global page scaling, smart Mermaid diagram fitting and a UI that follows
Obsidian's own language setting.

![Sample exported PDF page](docs/assets/export-sample.png)

## Features

- **Page-aware preview** — pages are rendered as A4, A5, B5, 16K, 32K, Letter,
  Legal or custom paper with configurable margins and global print scale.
- **Preview toolbar** — fit width / 100% / zoom in-out, previous/next page,
  page-number jump, PageUp/PageDown/Home/End navigation and scroll position
  preservation after re-formatting.
- **Mermaid & media fitting** — diagrams are measured and scaled as vectors;
  oversize images/diagrams are capped to one page instead of being clipped.
- **Long-content handling** — long code blocks can break across pages; tables
  repeat headers, split by row and shrink gracefully when too wide; page
  overflow is surfaced instead of silently clipped.
- **Polish** — style presets, header/footer preview, outline bookmarks, PDF
  metadata, open-after-export, custom title handling and live settings
  validation.
- **Self-checking export** — after saving, the PDF is read back to verify page
  count, bookmarks, images and embedded fonts; failures produce a diagnostics
  bundle.
- **Bilingual UI, automatic** — uses Chinese when Obsidian's language is any
  `zh*` variant; all other languages use English. There is no separate plugin
  language setting.

## Installation

### Community plugins (once listed)

`Settings → Community plugins → Browse` → search **Elegant PDF Export** → Install
→ Enable. After installation, reload Obsidian once; the plugin is desktop-only.

### BRAT

Add `Dh-atomheart/elegant-pdf-export` to BRAT while the repository has a
release with the current version.

### Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the latest GitHub
   Release.
2. Put them in `<your-vault>/.obsidian/plugins/elegant-pdf-export/`.
3. Reload Obsidian and enable **Elegant PDF Export** under
   `Settings → Community plugins`.

### Build from source

```bash
pnpm install
pnpm build          # type-check + production bundle -> main.js
```

## Usage

1. Open a Markdown note.
2. Run **Export current note to PDF** from the command palette, or right-click
   the note and choose **Export PDF (Elegant)**.
3. Adjust page size/orientation/margins, scale, style, Mermaid fitting,
   header/footer, bookmarks, metadata or title options in the dialog. The
   preview updates live; settings are saved automatically.
4. Use the preview toolbar to inspect pages, then click **Export PDF** and pick
   a destination. Enable **Open PDF after export** to open the result
   automatically.

### Settings summary

| Group | Options |
|---|---|
| Page | A4, A5, B5, 16K, 32K, Letter, Legal, Custom (mm); portrait/landscape; margins (default 16 mm, narrow 8 mm, none, custom mm) |
| Scale | Global page scale 50%–150%; Mermaid fit width / upscale / fixed percent / original |
| Style | Minimal / Academic / Modern presets |
| Header & footer | Title + date header, page/total footer; hidden when the relevant margin is 0; preview mirrors the print layout |
| Structure | Show title, outline bookmarks, metadata, open PDF after export |
| Preview | Fit width, 100%, zoom, page navigation; preview zoom never changes export layout |

## Language

The UI language is derived from Obsidian's own language setting every time the
plugin loads:

- `zh`, `zh-CN`, `zh-TW`, `zh-Hans`, `zh-HK`, … → **Chinese**
- every other language (English, Japanese, Korean, French, German, …) →
  **English**

No plugin-specific language option is stored. Changing Obsidian's language
takes effect after reloading Obsidian.

## Compatibility

- Desktop only (`isDesktopOnly: true`); mobile is not supported.
- Minimum Obsidian version: **1.5.7**.
- Manually verified on **Obsidian 1.15.0 / Windows** (A4 export and preview
  flows). Other platforms/versions should be verified via the test sample and
  issues/PRs.

## Privacy and data handling

- No telemetry, analytics or network upload is performed by the plugin itself.
- It reads the current note and vault images through Obsidian/local filesystem
  APIs to render and inline local images.
- On export it writes the PDF to the destination you choose.
- On export failure it writes diagnostics (settings snapshot, error stack and
  print HTML without inline image data; this may contain note text) into the OS
  temporary directory under `elegant-pdf-export/`. Review/delete these files
  before sharing them.
- Remote images and iframes in a note may still load from the internet during
  printing, depending on the note content.
- The HTML sanitizer removes scripts, inline event handlers, SMIL animations,
  `srcdoc` and dangerous URLs, but is defense-in-depth rather than a complete
  sandbox; CSS URLs and iframes are intentionally kept for compatibility.

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Known limitations

- Preview pagination approximates Chromium's print pagination. Page counts and
  break positions can differ; mismatches of two or more pages, missing
  bookmarks, clipped/overflowing content and wide tables are reported.
- Very large documents (over 500 pages) fall back to a continuous preview.
- Cancellation is cooperative between blocks/rows; a single giant paragraph or
  table can still take noticeable time before it checks cancellation.
- Remote images, over-12 MB individual images, over-48 MB total images and
  images outside the vault are not inlined.
- Bookmarks depend on Chromium emitting `af://` link annotations; missing
  anchors are omitted rather than pointing at page 1.
- Very small margins can hide header/footer in print; preview chrome is hidden
  below 6 mm to avoid overlap.
- Full list and historical notes: [docs/CHANGELOG-DETAILED.zh-CN.md](docs/CHANGELOG-DETAILED.zh-CN.md).

## Development

Requirements: Node.js **>= 18** and pnpm **9** (`pnpm-lock.yaml` is lockfile v9).

```bash
pnpm install
pnpm build            # tsc --noEmit + esbuild production bundle
pnpm test             # rebuilds, checks metadata, runs all 14 test files
pnpm check:metadata   # version/manifest/required-file checks
```

Automated tests live in [`tests/`](tests) (hand-written plain-Node test scripts,
including a fake-DOM pagination harness) and are copied into the ignored
`.test-build/` directory after TypeScript compilation. The main sample document
and assets for manual regression live in [`test/Elegant PDF 测试/`](test/Elegant PDF 测试/).

Key sources:

```
src/main.ts              plugin entry: commands + file menu
src/modal.ts             export dialog, preview toolbar, state machine, export flow
src/renderer.ts          Markdown rendering, heading anchors, collected CSS
src/paginate.ts          sync/async preview pagination engine
src/print.ts             hidden webview + printToPDF
src/postprocess.ts       bookmarks + metadata via pdf-lib
src/inspect.ts           PDF self-check (pages, outline, images, fonts)
src/preview-view.ts      preview zoom / scroll-anchor math
src/sanitize.ts          print HTML sanitization
src/i18n.ts              Obsidian-language-driven UI localization
src/settings.ts          settings model, validation, normalization
src/presets.ts           style presets + shared preview/print CSS
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines. CI runs
build/tests on Linux, Windows and macOS; the release workflow attaches
`main.js`, `manifest.json` and `styles.css` to a GitHub Release when a version
tag matching `manifest.json` (for example `0.5.0`) is pushed.

## License

[MIT](LICENSE) © 2026 D_H
