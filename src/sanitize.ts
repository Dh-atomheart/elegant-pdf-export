/**
 * URL and HTML sanitising for the print clone.
 *
 * Obsidian renders note HTML in a privileged renderer, so exported notes must
 * not carry executable markup into the hidden print webview. The DOM sanitizer
 * is intentionally conservative: it removes active content and event/script
 * attributes, but keeps styling, classes, SVG/MathML, iframes and data images
 * so the exported document looks the same.
 */

const CONTROL_AND_SPACE = /[\u0000-\u0020\u007f-\u009f]/g;

function normalizeForCheck(value: string): string {
  return value.replace(CONTROL_AND_SPACE, "").toLowerCase();
}

/**
 * True when a URL uses a scheme that can execute script or render active HTML.
 *
 * Leading/embedded ASCII whitespace and control characters are stripped first
 * (browsers ignore them when parsing schemes), so "java\nscript:" and
 * "  JavaScript:" are caught. Any `data:text/html` payload is treated as
 * dangerous because it can contain script.
 */
export function isDangerousUrl(value: string): boolean {
  if (typeof value !== "string") return false;
  const normalized = normalizeForCheck(value);
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html")
  );
}

/** Attributes whose value is a URL and therefore needs the scheme check. */
const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "xlink:href",
  "action",
  "formaction",
  "data",
  "poster",
]);

/**
 * A `srcset` carries several comma-separated URLs, so check the whole value
 * conservatively: if any dangerous scheme appears anywhere, drop the attribute.
 */
function srcsetIsDangerous(value: string): boolean {
  const normalized = normalizeForCheck(value);
  return (
    normalized.includes("javascript:") ||
    normalized.includes("vbscript:") ||
    normalized.includes("data:text/html")
  );
}

function sanitizeTree(root: ParentNode): void {
  // Remove active elements outright. SMIL animation elements could create an
  // event attribute or a javascript: URL after this one-pass attribute scan,
  // and a static print never needs them.
  root
    .querySelectorAll(
      "script, object, embed, base, meta, animate, animateTransform, animateMotion, set",
    )
    .forEach((element) => element.remove());

  root.querySelectorAll("*").forEach((element) => {
    const tag = element.tagName.toLowerCase();
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();

      // Inline handlers and iframe srcdoc (which can embed a whole document).
      if (name.startsWith("on") || name === "srcdoc") {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (URL_ATTRIBUTES.has(name)) {
        const value = attribute.value;
        const normalized = normalizeForCheck(value);
        const dataNotImage = normalized.startsWith("data:") && !/^data:image\//i.test(normalized);
        const frameData = tag === "iframe" && normalized.startsWith("data:");
        if (isDangerousUrl(value) || dataNotImage || frameData) {
          element.removeAttribute(attribute.name);
          continue;
        }
      }

      if (name === "srcset" && srcsetIsDangerous(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }

    // A nested <template> owns a separate DocumentFragment that
    // querySelectorAll on this tree cannot see; walk into it as well.
    if (element.tagName.toLowerCase() === "template") {
      const content = (element as HTMLTemplateElement).content;
      if (content) sanitizeTree(content);
    }
  });
}

/**
 * Strip executable content from an HTML string, returning sanitised HTML.
 *
 * Requires a DOM (Obsidian's renderer). Without one — e.g. when the module is
 * imported by Node tests — the input is returned unchanged so callers do not
 * crash outside the browser.
 */
export function sanitizeForPrint(html: string): string {
  if (typeof document === "undefined") return html;

  const template = document.createElement("template");
  template.innerHTML = html;
  sanitizeTree(template.content);
  return template.innerHTML;
}
