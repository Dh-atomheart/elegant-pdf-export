/* Verification for outline pruning: missing anchors never fall back to page 1. */
const { PDFDocument, PDFName, PDFString, PDFDict } = require("pdf-lib");
const { finalizePdf } = require("./postprocess.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message);
  }
};

(async () => {
  const doc = await PDFDocument.create();
  const pages = [doc.addPage([595, 842]), doc.addPage([595, 842])];

  // Chromium only positioned bp-h-1 (page 2) and bp-h-2 (page 2).
  const annots = [
    [0, "af://bp-h-1"],
    [1, "af://bp-h-2"],
  ];
  annots.forEach(([pageIndex, uri], i) => {
    const annot = doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [50, 700 - i * 40, 200, 720 - i * 40],
      Border: [0, 0, 0],
      A: { S: "URI", URI: PDFString.of(uri) },
    });
    const ref = doc.context.register(annot);
    pages[pageIndex].node.set(PDFName.of("Annots"), doc.context.obj([ref]));
  });

  const bytes = await doc.save();
  const pageRefs = pages.map((page) => page.ref.toString());

  // bp-h-0 is the auto-generated title, hidden by the user so its anchor is
  // missing. bp-h-1 is a subsection of it; bp-h-2 is the next chapter.
  const headings = [
    { id: "bp-h-0", title: "Doc Title (hidden)", level: 1, children: [], generated: true },
    { id: "bp-h-1", title: "Subsection", level: 2, children: [] },
    { id: "bp-h-2", title: "Chapter Two", level: 1, children: [] },
  ];

  const out = await finalizePdf(new Uint8Array(bytes), {
    headings,
    bookmarks: true,
    metadata: false,
    title: "x",
  });
  const res = await PDFDocument.load(out);
  const ctx = res.context;
  const root = ctx.lookup(res.catalog.get(PDFName.of("Outlines")), PDFDict);
  check(Boolean(root), "outline exists for the placed headings");

  const collected = [];
  const walk = (node, depth) => {
    let child = node.get(PDFName.of("First"));
    while (child) {
      const entry = ctx.lookup(child, PDFDict);
      const arr = entry.get(PDFName.of("Dest"))?.asArray?.() ?? [];
      collected.push({
        depth,
        title: entry.get(PDFName.of("Title")).decodeText(),
        page: arr[0]?.toString?.() ?? "",
      });
      walk(entry, depth + 1);
      child = entry.get(PDFName.of("Next"));
    }
  };
  walk(root, 0);

  check(collected.length === 2, "2 bookmarks written (missing one dropped)", collected.length);
  check(collected[0]?.title === "Subsection" && collected[0]?.depth === 0, "placed child promoted to root", collected[0]);
  check(collected[0]?.page === pageRefs[0], "promoted child points to page 1 (page 2 of PDF)", collected[0]);
  check(collected[1]?.title === "Chapter Two" && collected[1]?.depth === 0, "next chapter at root", collected[1]);
  check(collected[1]?.page === pageRefs[1], "next chapter points to page 2", collected[1]);
  check(
    !collected.some((item) => item.title === "Doc Title (hidden)"),
    "hidden generated title is not in the outline",
  );

  // Missing everything: no outline at all rather than a bogus page-1 entry.
  const out2 = await finalizePdf(new Uint8Array(bytes), {
    headings: [{ id: "bp-h-missing", title: "Nope", level: 1, children: [] }],
    bookmarks: true,
    metadata: false,
    title: "x",
  });
  const res2 = await PDFDocument.load(out2);
  check(!res2.catalog.get(PDFName.of("Outlines")), "no placed headings -> no outline");

  if (failures > 0) {
    console.error(`\n${failures} ASSERTION(S) FAILED`);
    process.exitCode = 1;
  } else {
    console.log("\nOUTLINE TESTS PASSED");
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
