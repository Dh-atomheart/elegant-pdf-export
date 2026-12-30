import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFStream } from "pdf-lib";

/**
 * A cheap, read-only summary of what actually landed in the PDF.
 *
 * The preview pagination is an approximation of Chromium's print pagination, so
 * "what I saw" and "what I got" can disagree. Reading the finished file back is
 * the only way to tell the user the truth about page count, outline and assets
 * instead of assuming the export went to plan.
 */
export interface PdfInspection {
  pages: number;
  bytes: number;
  /** Number of bookmarks in the document outline (0 when none was written). */
  outlineItems: number;
  /** Embedded font programs (a proxy for "text will render everywhere"). */
  embeddedFonts: number;
  /** Image XObjects, including duplicates per page. */
  images: number;
}

function lookupNumber(doc: PDFDocument, dict: PDFDict, key: string): number | null {
  const value = dict.get(PDFName.of(key));
  if (!value) return null;
  const resolved = doc.context.lookup(value);
  return resolved instanceof PDFNumber ? resolved.asNumber() : null;
}

/**
 * Image XObjects and font programs are streams, not plain dictionaries, so a
 * naive `instanceof PDFDict` scan sees neither of them.
 */
function dictionaryOf(object: unknown): PDFDict | null {
  if (object instanceof PDFDict) return object;
  if (object instanceof PDFStream) return object.dict;
  return null;
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspection> {
  const doc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    throwOnInvalidObject: false,
  });

  const summary: PdfInspection = {
    pages: doc.getPageCount(),
    bytes: bytes.byteLength,
    outlineItems: 0,
    embeddedFonts: 0,
    images: 0,
  };

  const outlines = doc.catalog.get(PDFName.of("Outlines"));
  if (outlines) {
    const resolved = doc.context.lookup(outlines);
    if (resolved instanceof PDFDict) {
      const count = lookupNumber(doc, resolved, "Count");
      if (count !== null) summary.outlineItems = Math.abs(count);
    }
  }

  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    const dict = dictionaryOf(object);
    if (!dict) continue;

    const type = dict.get(PDFName.of("Type"))?.toString();

    if (type === "/FontDescriptor") {
      const hasProgram =
        dict.has(PDFName.of("FontFile")) ||
        dict.has(PDFName.of("FontFile2")) ||
        dict.has(PDFName.of("FontFile3"));
      if (hasProgram) summary.embeddedFonts += 1;
      continue;
    }

    if (dict.get(PDFName.of("Subtype"))?.toString() === "/Image") {
      summary.images += 1;
    }
  }

  return summary;
}
