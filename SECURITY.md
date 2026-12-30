# Security Policy

## Supported versions

Security fixes are applied to the latest release line. Please reproduce issues
on the latest `main`/release before reporting.

## Reporting a vulnerability

Please **do not** open a public issue for a potential vulnerability. Use the
repository's **Security → Report a vulnerability** (GitHub private security
advisory) and include:

- affected version (see `manifest.json`);
- Obsidian and Electron versions and operating system;
- reproduction steps or a minimal sample note;
- expected vs. actual behavior, and any relevant console output.

Please redact note content and local paths before sharing diagnostics. Failure
diagnostics written under the OS temp directory (`elegant-pdf-export/`) may
contain note text and are not uploaded automatically.

## Scope and data handling

- The plugin performs local rendering and PDF export; it has no telemetry or
  analytics and uploads nothing on its own.
- It reads the active note and vault images (via Obsidian APIs/local
  filesystem), and writes only the PDF destination you choose plus optional
  failure diagnostics in the OS temp directory.
- Notes may reference remote images or iframes; the print webview may load
  those resources over the network while exporting.
- `sanitizeForPrint()` is defense-in-depth, not a complete HTML sandbox. It
  removes `script`/`object`/`embed`/`base`/`meta`, SMIL animation elements,
  inline `on*` event attributes, `srcdoc`, and dangerous/non-image `data:` URLs;
  it intentionally retains styles, SVG/MathML content, CSS `url()` references,
  and iframes for compatibility.
- Saved PDFs and diagnostics are local files; protect them like any other note
  export.
