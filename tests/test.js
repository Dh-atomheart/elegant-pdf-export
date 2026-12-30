/* Standalone verification for src/postprocess.ts (compiled to CJS). */
const { PDFDocument, PDFName, PDFString, PDFDict } = require("pdf-lib");
const { finalizePdf } = require("./postprocess.js");

const assert = (cond, message) => {
  if (!cond) {
    console.error("ASSERTION FAILED:", message);
    process.exitCode = 1;
  }
};

(async () => {
  const doc = await PDFDocument.create();
  const pages = [doc.addPage([595, 842]), doc.addPage([595, 842]), doc.addPage([595, 842])];

  // Simulate the Link annotations Chromium emits for <a href="af://bp-h-N">.
  pages.forEach((page, i) => {
    const annot = doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [50, 700 - i * 50, 200, 720 - i * 50],
      Border: [0, 0, 0],
      A: { S: "URI", URI: PDFString.of(`af://bp-h-${i}`) },
    });
    const ref = doc.context.register(annot);
    page.node.set(PDFName.of("Annots"), doc.context.obj([ref]));
  });

  const bytes = await doc.save();
  const pageRefs = pages.map((page) => page.ref.toString());

  const headings = [
    { id: "bp-h-0", title: "第一章 绪论", level: 1, children: [] },
    { id: "bp-h-1", title: "1.1 背景", level: 2, children: [] },
    { id: "bp-h-2", title: "第二章 方法", level: 1, children: [] },
  ];

  // ---- Case 1: bookmarks + metadata on ----
  const out = await finalizePdf(new Uint8Array(bytes), {
    headings,
    bookmarks: true,
    metadata: true,
    title: "测试标题",
    author: "作者",
    keywords: ["a", "b"],
  });

  const res = await PDFDocument.load(out);
  const ctx = res.context;
  const outlinesRef = res.catalog.get(PDFName.of("Outlines"));

  assert(Boolean(outlinesRef), "Outlines should exist");
  assert(res.getTitle() === "测试标题", `Title wrong: ${res.getTitle()}`);
  assert(res.getAuthor() === "作者", `Author wrong: ${res.getAuthor()}`);
  assert(String(res.getKeywords()).includes("a"), "Keywords missing");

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
  walk(ctx.lookup(outlinesRef, PDFDict), 0);

  console.log("1) outline:", JSON.stringify(collected, null, 0));
  assert(collected.length === 3, `expected 3 outline nodes, got ${collected.length}`);
  assert(collected[0].title === "第一章 绪论" && collected[0].depth === 0, "root 1 wrong");
  assert(collected[1].title === "1.1 背景" && collected[1].depth === 1, "child depth wrong");
  assert(collected[2].title === "第二章 方法" && collected[2].depth === 0, "root 2 wrong");
  assert(collected[0].page === pageRefs[0], "heading 1 should point to page 1");
  assert(collected[1].page === pageRefs[1], "heading 2 should point to page 2");
  assert(collected[2].page === pageRefs[2], "heading 3 should point to page 3");

  res.getPages().forEach((p, i) => {
    const n = p.node.Annots()?.size() ?? 0;
    console.log(`1) page ${i} annots after strip:`, n);
    assert(n === 0, `page ${i} still has af:// annotations`);
  });

  // ---- Case 2: bookmarks off -> no outline, anchors still stripped ----
  const out2 = await finalizePdf(new Uint8Array(bytes), {
    headings,
    bookmarks: false,
    metadata: false,
    title: "x",
  });
  const res2 = await PDFDocument.load(out2);
  assert(!res2.catalog.get(PDFName.of("Outlines")), "bookmarks off should have no outline");
  res2.getPages().forEach((p, i) => {
    const n = p.node.Annots()?.size() ?? 0;
    console.log(`2) page ${i} annots (bookmarks off):`, n);
    assert(n === 0, `page ${i} not stripped when bookmarks off`);
  });

  // ---- Case 3: no anchors at all -> must not throw ----
  const plain = await PDFDocument.create();
  plain.addPage([595, 842]);
  const out3 = await finalizePdf(new Uint8Array(await plain.save()), {
    headings,
    bookmarks: true,
    metadata: true,
    title: "空文档",
  });
  const res3 = await PDFDocument.load(out3);
  assert(!res3.catalog.get(PDFName.of("Outlines")), "no anchors should skip outline");

  console.log(process.exitCode ? "\nFAILED" : "\nALL CHECKS PASSED");
})().catch((error) => {
  console.error("TEST FAILED:", error);
  process.exit(1);
});
