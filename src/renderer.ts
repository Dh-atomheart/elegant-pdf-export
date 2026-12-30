import {
  App,
  Component,
  loadMermaid,
  MarkdownRenderer,
  TFile,
  type FrontMatterCache,
} from "obsidian";
import type { HeadingNode } from "./postprocess";
import { startsWithH1 } from "./markdown-text";
import { L } from "./i18n";

export interface RenderedDocument {
  /** Rendered body HTML (already contains heading anchors + title). */
  html: string;
  /** Collected stylesheet text from the running app. */
  css: string;
  headings: HeadingNode[];
  frontMatter: FrontMatterCache;
  title: string;
  /** True when the renderer generated the `.__title__` H1 (note has no own H1). */
  generatedTitle: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Copy every readable stylesheet from the running app so the exported document
 * keeps Obsidian's theme, callouts, syntax highlighting, math, etc.
 */
export function collectCss(): string {
  const parts: string[] = [];

  Array.from(document.styleSheets).forEach((sheet) => {
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner && owner.classList?.contains("bp-print-style")) return;
    try {
      const rules = sheet.cssRules;
      if (!rules) return;
      for (let i = 0; i < rules.length; i += 1) parts.push(rules[i].cssText);
    } catch {
      // Cross-origin or protected sheet — skip silently.
    }
  });

  parts.push(`
/* ---- Elegant PDF Export print patch ---- */
html, body { background: #ffffff !important; }
.markdown-preview-view { height: auto !important; max-height: none !important; overflow: visible !important; }
.markdown-preview-view .markdown-preview-sizer { min-height: 0 !important; padding-bottom: 0 !important; }
.markdown-embed, .file-embed, .internal-embed { break-inside: avoid; page-break-inside: avoid; }
.markdown-rendered .heading-collapse-indicator { display: none !important; }
`);

  return parts.join("\n");
}

/** Wait until Mermaid (and other async diagrams) have produced their SVGs. */
async function waitForDiagrams(root: HTMLElement, timeout = 4000): Promise<void> {
  const start = Date.now();
  let last = -1;

  while (Date.now() - start < timeout) {
    const count = root.querySelectorAll("svg").length;
    if (count > 0 && count === last) return;
    if (count === 0 && last === 0 && Date.now() - start > 700) return;
    last = count;
    await sleep(100);
  }
}

/**
 * Obsidian fills `![[embeds]]` asynchronously after the render call returns.
 * Without waiting, the PDF would contain empty embed boxes.
 */
async function waitForEmbeds(
  app: App,
  root: HTMLElement,
  sourcePath: string,
  timeout = 2500,
): Promise<void> {
  const outstanding = (): number =>
    Array.from(root.querySelectorAll(".internal-embed")).filter((embed) => {
      if (embed.classList.contains("is-loaded") || embed.classList.contains("mod-error")) {
        return false;
      }
      if (embed.querySelector(".markdown-embed-content, img, video, audio, iframe, canvas")) {
        return false;
      }
      const src = (embed.getAttribute("src") ?? "").split("#")[0].trim();
      // External links and missing targets will never load; do not wait on them.
      if (!src || src.includes("://")) return false;
      if (!app.metadataCache.getFirstLinkpathDest(src, sourcePath)) return false;
      return true;
    }).length;

  const start = Date.now();
  while (outstanding() > 0 && Date.now() - start < timeout) {
    await sleep(80);
  }
}

/**
 * Fallback for cases where the markdown post-processor did not turn
 * ```mermaid blocks into SVGs. Uses Obsidian's public `loadMermaid()`.
 */
async function renderMermaidFallback(root: HTMLElement): Promise<void> {
  const blocks = Array.from(
    root.querySelectorAll<HTMLElement>("pre > code.language-mermaid"),
  );
  if (blocks.length === 0) return;

  let mermaid: { render: (id: string, text: string) => Promise<{ svg: string }> };
  try {
    mermaid = await loadMermaid();
  } catch (error) {
    console.warn("Elegant PDF Export: loadMermaid failed", error);
    return;
  }

  let index = 0;
  for (const code of blocks) {
    const pre = code.parentElement;
    if (!pre || pre.querySelector("svg")) continue;

    const source = code.textContent ?? "";
    try {
      const { svg } = await mermaid.render(`bp-mermaid-${index++}`, source);
      const wrapper = document.createElement("div");
      wrapper.className = "mermaid";
      wrapper.innerHTML = svg;
      pre.replaceWith(wrapper);
    } catch (error) {
      console.warn("Elegant PDF Export: mermaid fallback render failed", error);
    }
  }
}

/**
 * Give every heading an invisible `af://` anchor. Chromium turns those into
 * Link annotations, which we later read back to place PDF bookmarks.
 */
function decorateHeadings(root: HTMLElement): HeadingNode[] {
  const nodes: HeadingNode[] = [];
  const headings = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"))
    // Headings from embedded notes should not pollute the outline.
    .filter((el) => !el.closest(".markdown-embed, .internal-embed"));

  headings.forEach((el, index) => {
    const title = (el.textContent ?? "").trim();
    if (!title) return;
    const level = Number.parseInt(el.tagName.slice(1), 10) || 1;
    const id = `bp-h-${index}`;
    el.id = id;

    const anchor = document.createElement("a");
    anchor.className = "bp-anchor";
    anchor.setAttribute("href", `af://${id}`);
    anchor.setAttribute("aria-hidden", "true");
    anchor.textContent = "\u200B";
    el.insertBefore(anchor, el.firstChild);

    nodes.push({
      id,
      title,
      level,
      children: [],
      // The auto-generated title is optional in the PDF. Remember which outline
      // node it is, so hiding it cannot leave a bookmark behind.
      ...(el.classList.contains("__title__") ? { generated: true } : {}),
    });
  });

  return nodes;
}

export async function renderMarkdown(app: App, file: TFile): Promise<RenderedDocument> {
  const markdown = await app.vault.cachedRead(file);
  const frontMatter = (app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as FrontMatterCache;
  const title = String(frontMatter.title ?? file.basename);

  const component = new Component();
  component.load();

  // Off-screen but laid out, so Mermaid gets a real container to measure.
  const staging = document.body.createDiv({ cls: "bp-staging" });
  staging.style.cssText =
    "position:fixed;left:-20000px;top:0;width:820px;height:auto;visibility:hidden;pointer-events:none;";

  const view = staging.createDiv({
    cls: "markdown-preview-view markdown-rendered bp-document theme-light",
  });
  const content = view.createDiv({ cls: "bp-content" });

  // Most notes already start with their own H1; adding a generated title on top
  // of it would print the title twice (and duplicate the outline root).
  const generatedTitle = startsWithH1(markdown)
    ? null
    : content.createEl("h1", { text: title, cls: "__title__" });
  if (generatedTitle) generatedTitle.id = "bp-title";

  try {
    await MarkdownRenderer.render(app, markdown, content, file.path, component);
  } catch (error) {
    console.error("Elegant PDF Export: Markdown 渲染失败", error);
  }
  // Obsidian 1.15 renders YAML frontmatter as a hidden `pre.frontmatter`
  // element. It is invisible and must not take part in pagination: a heading
  // keep-with-next rule would otherwise count it as "page already has content"
  // and push the opening heading to page 2, leaving page 1 blank.
  content.querySelectorAll("pre.frontmatter.language-yaml").forEach((node) => node.remove());
  // A note containing only frontmatter still has the generated title; an empty
  // body with an own H1 still has that heading. Only a completely empty result
  // means rendering genuinely failed.
  if (content.childElementCount === 0 && markdown.trim().length > 0) {
    staging.detach();
    component.unload();
    throw new Error(
      L(
        "Markdown rendering produced no content. Check the note or the console log.",
        "Markdown 渲染结果为空，请检查文档或控制台日志",
      ),
    );
  }

  // Safety net (e.g. a note that starts with an HTML comment and then an H1):
  // when the first rendered block is a heading, drop the generated title.
  if (generatedTitle) {
    const rendered = generatedTitle.nextElementSibling;
    const firstBlock = rendered
      ? rendered.tagName === "H1"
        ? rendered
        : rendered.firstElementChild
      : null;
    if (firstBlock && firstBlock.tagName === "H1") generatedTitle.remove();
  }

  await waitForEmbeds(app, content, file.path);
  await waitForDiagrams(content);
  await renderMermaidFallback(content);

  const headings = decorateHeadings(content);
  const hasGeneratedTitle = Boolean(content.querySelector(".__title__"));
  const html = content.innerHTML;
  const css = collectCss();

  staging.detach();
  component.unload();

  return { html, css, headings, frontMatter, title, generatedTitle: hasGeneratedTitle };
}
