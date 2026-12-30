# Contributing

Thanks for considering a contribution to Elegant PDF Export!

## Development setup

Requirements: Node.js >= 18 and pnpm 9.

```bash
pnpm install
pnpm build            # typecheck + production bundle
pnpm test             # rebuild + metadata check + all automated tests
pnpm check:metadata   # manifest/package/versions/files consistency
```

`pnpm test` rebuilds `main.js` first so the smoke test runs against the current
source. Automated tests are tracked in [`tests/`](tests); do not put hand-written
tests in `.test-build/` (it is an ignored compilation output).

## Making changes

- Keep user-facing strings localized with `L(english, chinese)` from
  [`src/i18n.ts`](src/i18n.ts). The UI follows Obsidian's language: any `zh*`
  language uses Chinese, everything else uses English. Do not add a separate
  plugin language setting.
- Preserve the shared preview/print CSS in `src/presets.ts`; avoid divergent
  preview-only rules unless necessary.
- Add or update tests under `tests/` for pure/DOM logic changes.
- Do not commit `.scratch/`, `.test-build/`, `.backup/`, personal vault exports,
  PDFs generated during manual testing, or debug logs.
- Use UTF-8 **without BOM** for JSON/TS/JS/MD files. `.gitattributes` enforces
  LF line endings for text.
- Bump the version consistently in `manifest.json`, `package.json`,
  `versions.json` and `CHANGELOG.md` when preparing a release.

## Manual regression sample

The sample vault folder [`test/Elegant PDF 测试/`](test/Elegant PDF 测试/) is
the reference document for manual testing (long paragraphs, code, tables,
Mermaid, images, callouts, embeds, formulas, page-size checks).

## Pull requests

1. Keep changes focused; describe the problem and the solution.
2. Run `pnpm test` and include the result in your PR.
3. Note the Obsidian version(s) and OS used for manual verification.
4. For user-facing changes, mention both English and Chinese UI behavior.

By contributing, you agree that your contributions are licensed under the
project's [MIT License](LICENSE).
