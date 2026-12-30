# Changelog

All notable changes to Elegant PDF Export are recorded here. Older, more
detailed Chinese release notes and verification logs are kept in
[`docs/CHANGELOG-DETAILED.zh-CN.md`](docs/CHANGELOG-DETAILED.zh-CN.md).

## 0.5.0

### Added

- Automatic bilingual UI: the plugin reads Obsidian's language setting and uses
  Chinese for `zh`, `zh-CN`, `zh-TW`, `zh-Hans` and similar Chinese variants;
  every other language uses English. There is no separate plugin language
  setting. This covers commands, menus, the export dialog, validation messages,
  status/notices and diagnostics labels.
- Public-repository readiness: MIT `LICENSE`, author/repository metadata,
  tracked automated tests under `tests/`, CI and release workflows, metadata
  validation, issue/PR templates, security/contribution docs and bilingual
  README files.

### Changed

- `pnpm test` now rebuilds the bundle, checks release metadata, compiles the
  testable modules, copies the tracked tests into `.test-build/`, and runs all
  test files (14 at this release).
- Removed the platform-specific `@esbuild/win32-x64` direct dependency so
  installs/builds can work on Windows, macOS and Linux.
- Repository metadata now declares `minAppVersion: 1.5.7` (matching the
  Obsidian API typings used by the project); the plugin was manually verified
  on Obsidian 1.15.0.

### Fixed

- No functional PDF changes beyond the localized user-facing text.

## 0.4.0

- Preview toolbar (fit width / 100% / zoom / page navigation), responsive layout,
  custom paper width/height inputs, live validation, instant settings saving,
  render error retry, open-after-export, page header/footer preview overlays.
- Preview performance: reused stage DOM, async/chunked pagination with progress
  and cancellation, atomic page swap, scroll-anchor preservation, view zoom.
- Correctness/security: hidden generated title no longer leaves a bookmark;
  missing outline anchors are pruned; wide tables shrink with warnings; page
  overflow is surfaced; print HTML sanitizing; vault-scoped inline images;
  non-overwriting save fallback; serialized settings writes.

## 0.3.0

- Post-export PDF self-check: page-count comparison, bookmark validation, file
  size warning, diagnostics bundle on failure, settings validation guard.

## 0.2.2

- Fixed blank Callouts in the preview in dark app themes (forced light paper
  theme and normal blend mode) and uniform table-header backgrounds.

## 0.2.1

- Fixed nested print root so Obsidian print rules (folded Callouts, embeds,
  links, colors) apply; avoided duplicate generated titles; reduced media
  page-height ratio to avoid orphan headings.

## 0.2.0

- Added B5 / 16K / 32K paper sizes, one-page media height cap, long-code page
  breaking, asset inlining and missing-image warnings, embed waiting and
  heading-title deduplication.

## 0.1.0 – 0.1.2

- Initial plugin: scalable previewable PDF export, page sizes/margins, Mermaid
  fitting, style presets, bookmarks and metadata, blank-page and print-timeout
  fixes.
