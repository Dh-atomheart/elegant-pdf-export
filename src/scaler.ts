import type { MermaidFitMode } from "./settings";

export interface MermaidFitResult {
  total: number;
  scaled: number;
}

const MERMAID_SELECTOR = ".mermaid, .block-language-mermaid, [data-processed='true']";

function naturalSize(svg: SVGSVGElement): { width: number; height: number } | null {
  const vb = svg.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) {
    return { width: vb.width, height: vb.height };
  }
  const w = parseFloat(svg.getAttribute("width") ?? "");
  const h = parseFloat(svg.getAttribute("height") ?? "");
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    return { width: w, height: h };
  }
  const r = svg.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) {
    return { width: r.width, height: r.height };
  }
  return null;
}

function ensureBadge(box: HTMLElement, ratio: number): void {
  let badge = box.querySelector<HTMLElement>(":scope > .bp-badge");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "bp-badge";
    box.appendChild(badge);
  }
  badge.textContent = `${Math.round(ratio * 100)}%`;
}

function removeBadge(box: HTMLElement): void {
  box.querySelectorAll<HTMLElement>(":scope > .bp-badge").forEach((badge) => badge.remove());
}

/**
 * Pure width decision, kept separate so it can be unit-tested without a DOM.
 * Returns `null` for "keep original size".
 */
export function computeTargetWidth(
  naturalWidth: number,
  layoutWidth: number,
  mode: MermaidFitMode,
  percent: number,
): number | null {
  if (mode === "original") return null;
  if (mode === "upscale") return layoutWidth;
  if (mode === "percent") {
    // Percentage of the content box, capped so a diagram never overflows the page.
    return Math.min(layoutWidth, layoutWidth * (percent / 100));
  }
  // fit-width: shrink-only, never enlarge small diagrams.
  return Math.min(naturalWidth, layoutWidth);
}

/**
 * Cap a chosen width so the rendered element keeps its aspect ratio but is
 * never taller than `maxHeightPx`. Used to guarantee that a diagram fits on a
 * single page instead of being split or clipped by the print pipeline.
 */
export function clampWidthToHeight(
  width: number,
  naturalWidth: number,
  naturalHeight: number,
  maxHeightPx: number,
): number {
  if (!(maxHeightPx > 0) || !(naturalWidth > 0) || !(naturalHeight > 0)) return width;
  const widthAtMaxHeight = (maxHeightPx * naturalWidth) / naturalHeight;
  return Math.min(width, widthAtMaxHeight);
}

/**
 * Measure every Mermaid SVG inside `root` and pin an explicit pixel width so it
 * never overflows the content box, and (optionally) grows to fill it.
 *
 * Width is expressed in *layout* pixels (scale = 1). The caller applies the
 * global scale afterwards (preview via CSS zoom, PDF via printToPDF scale), so
 * the two stay consistent.
 */
export function fitMermaid(
  root: HTMLElement,
  layoutWidth: number,
  mode: MermaidFitMode,
  percent: number,
  maxHeightPx = 0,
): MermaidFitResult {
  const svgs = new Set<SVGSVGElement>();

  root.querySelectorAll<HTMLElement>(MERMAID_SELECTOR).forEach((box) => {
    const svg = box.querySelector("svg");
    if (svg) svgs.add(svg);
  });
  // Fallback: bare mermaid SVGs (some Obsidian versions keep the id on the svg).
  root.querySelectorAll<SVGSVGElement>("svg[id^='mermaid']").forEach((svg) => svgs.add(svg));

  let total = 0;
  let scaled = 0;

  svgs.forEach((svg) => {
    let box = svg.closest<HTMLElement>(MERMAID_SELECTOR);
    if (box instanceof SVGElement) {
      box = box.parentElement as HTMLElement | null;
    }
    if (box) {
      box.style.breakInside = "avoid";
      box.style.pageBreakInside = "avoid";
    }

    const nat = naturalSize(svg);
    if (!nat) return;
    total += 1;

    const requested = computeTargetWidth(nat.width, layoutWidth, mode, percent);
    if (requested === null) {
      // "original" must undo an earlier fitted width/height, not just the badge.
      svg.style.maxWidth = "100%";
      const raw = svg.style as unknown as {
        removeProperty?: (name: string) => void;
      } & Record<string, unknown>;
      for (const name of ["width", "height", "display", "margin"]) {
        if (typeof raw.removeProperty === "function") raw.removeProperty(name);
        else raw[name] = "";
      }
      if (box) removeBadge(box);
      return;
    }
    if (!Number.isFinite(requested) || requested <= 0) {
      if (box) removeBadge(box);
      return;
    }

    // Never taller than one page: shrink width (and height) proportionally.
    const target = clampWidthToHeight(requested, nat.width, nat.height, maxHeightPx);
    const ratio = target / nat.width;
    svg.style.width = `${Math.round(target)}px`;
    svg.style.height = `${Math.round(nat.height * ratio)}px`;
    svg.style.maxWidth = "100%";
    svg.style.display = "block";
    svg.style.margin = "0 auto";

    if (Math.abs(ratio - 1) > 0.01) {
      scaled += 1;
      if (box) ensureBadge(box, ratio);
    } else if (box) {
      // Back at (or within 1% of) natural size: the old percentage would lie.
      removeBadge(box);
    }
  });

  return { total, scaled };
}
