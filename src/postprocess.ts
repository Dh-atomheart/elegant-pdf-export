import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef } from "pdf-lib";
import { L } from "./i18n";

export interface HeadingNode {
  id: string;
  title: string;
  level: number;
  children: HeadingNode[];
  /** True for the auto-generated document title (hidden when `showTitle` is off). */
  generated?: boolean;
}

interface OutlineNode {
  title: string;
  id: string;
  level: number;
  children: OutlineNode[];
}

function buildTree(headings: HeadingNode[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];

  headings.forEach((heading) => {
    const node: OutlineNode = {
      title: heading.title,
      id: heading.id,
      level: heading.level,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  });

  return roots;
}

/** Map `af://<id>` link annotations (emitted by Chromium) to page + Y position. */
function readAnchorPositions(doc: PDFDocument): Map<string, [number, number]> {
  const positions = new Map<string, [number, number]>();

  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.Annots();
    if (!annots) return;
    const count = annots.size();

    for (let i = 0; i < count; i += 1) {
      try {
        const annot = annots.lookup(i, PDFDict);
        if (annot.get(PDFName.of("Subtype"))?.toString() !== "/Link") continue;

        const action = annot.get(PDFName.of("A"));
        if (!(action instanceof PDFDict)) continue;

        const uri = action.get(PDFName.of("URI"))?.toString() ?? "";
        const match = /^\(af:\/\/(.+)\)$/.exec(uri);
        if (!match) continue;

        const rect = (annot.get(PDFName.of("Rect")) as PDFArray).asRectangle();
        positions.set(match[1], [pageIndex, rect.y]);
      } catch {
        /* ignore malformed annotations */
      }
    }
  });

  return positions;
}

function stripAnchorAnnotations(doc: PDFDocument): void {
  doc.getPages().forEach((page) => {
    const annots = page.node.Annots();
    if (!annots) return;

    const keep: PDFRef[] = [];
    const count = annots.size();

    for (let i = 0; i < count; i += 1) {
      let uri = "";
      try {
        const annot = annots.lookup(i, PDFDict);
        if (annot.get(PDFName.of("Subtype"))?.toString() === "/Link") {
          const action = annot.get(PDFName.of("A"));
          if (action instanceof PDFDict) {
            uri = action.get(PDFName.of("URI"))?.toString() ?? "";
          }
        }
      } catch {
        /* ignore */
      }
      if (!uri.startsWith("(af://")) keep.push(annots.get(i) as PDFRef);
    }

    page.node.set(PDFName.of("Annots"), doc.context.obj(keep));
  });
}

/** Number of descendants below a node (its own /Count when open). */
function subtreeCount(node: OutlineNode): number {
  return node.children.reduce((total, child) => total + 1 + subtreeCount(child), 0);
}

function writeOutline(
  doc: PDFDocument,
  roots: OutlineNode[],
  positions: Map<string, [number, number]>,
): boolean {
  if (roots.length === 0) return false;

  const pageRefs: PDFRef[] = [];
  doc.catalog.Pages().traverse((node, ref) => {
    if (node.get(node.context.obj("Type"))?.toString() === "/Page") pageRefs.push(ref);
  });
  if (pageRefs.length === 0) return false;

  const rootRef = doc.context.nextRef();
  const refs = new WeakMap<OutlineNode, PDFRef>();

  const flatten = (nodes: OutlineNode[]): OutlineNode[] =>
    nodes.flatMap((node) => [node, ...flatten(node.children)]);
  const all = flatten(roots);
  all.forEach((node) => refs.set(node, doc.context.nextRef()));

  const assign = (nodes: OutlineNode[], parent: PDFRef) => {
    nodes.forEach((node, index) => {
      const position = positions.get(node.id);
      const dest = position
        ? [pageRefs[position[0]], "XYZ", null, position[1], null]
        : [pageRefs[0], "Fit"];

      const childrenPart =
        node.children.length > 0
          ? {
              First: refs.get(node.children[0]),
              Last: refs.get(node.children[node.children.length - 1]),
              // PDF /Count counts every open descendant, not just direct kids.
              Count: subtreeCount(node),
            }
          : {};

      doc.context.assign(
        refs.get(node)!,
        doc.context.obj({
          Title: PDFHexString.fromText(node.title || L("Untitled", "未命名")),
          Parent: parent,
          ...(index > 0 ? { Prev: refs.get(nodes[index - 1]) } : {}),
          ...(index < nodes.length - 1 ? { Next: refs.get(nodes[index + 1]) } : {}),
          ...childrenPart,
          Dest: dest,
        }),
      );

      if (node.children.length > 0) assign(node.children, refs.get(node)!);
    });
  };

  assign(roots, rootRef);

  doc.context.assign(
    rootRef,
    doc.context.obj({
      Type: "Outlines",
      First: refs.get(roots[0]),
      Last: refs.get(roots[roots.length - 1]),
      Count: all.length,
    }),
  );
  doc.catalog.set(PDFName.of("Outlines"), rootRef);

  return true;
}

/** Keep only headings Chromium actually positioned; promote their children. */
function pruneMissingPositions(
  nodes: OutlineNode[],
  positions: Map<string, [number, number]>,
): OutlineNode[] {
  const result: OutlineNode[] = [];
  for (const node of nodes) {
    const children = pruneMissingPositions(node.children, positions);
    if (positions.has(node.id)) {
      result.push({ ...node, children });
    } else {
      // Never point a missing anchor at page 1: drop it and lift any placed
      // descendants to its level so the remaining outline stays useful.
      result.push(...children);
    }
  }
  return result;
}

export interface FinalizeOptions {
  headings: HeadingNode[];
  bookmarks: boolean;
  metadata: boolean;
  title: string;
  author?: string;
  keywords?: string[];
}

export async function finalizePdf(
  bytes: Uint8Array,
  options: FinalizeOptions,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);

  if (options.metadata) {
    if (options.title) doc.setTitle(options.title, { showInWindowTitleBar: true });
    if (options.author) doc.setAuthor(options.author);
    if (options.keywords?.length) doc.setKeywords(options.keywords);
    doc.setCreator("Elegant PDF Export");
    doc.setProducer("Elegant PDF Export");
  }

  const positions = readAnchorPositions(doc);
  if (options.bookmarks && positions.size > 0) {
    const roots = pruneMissingPositions(buildTree(options.headings), positions);
    if (roots.length > 0) writeOutline(doc, roots, positions);
  }
  // Always drop the internal af:// links so readers never see dead links.
  stripAnchorAnnotations(doc);

  return doc.save();
}
