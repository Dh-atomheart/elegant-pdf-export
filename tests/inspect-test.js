/* Verification for the export self-check: what we read back from the PDF. */
const { PDFDocument, PDFName, PDFNumber } = require("pdf-lib");
const { inspectPdf } = require("./inspect.js");

let failures = 0;
const check = (cond, message, actual) => {
  if (!cond) {
    failures += 1;
    console.error("FAIL:", message, "| actual:", JSON.stringify(actual));
  } else {
    console.log("ok:", message, "=", JSON.stringify(actual));
  }
};

async function main() {
  /* ---------------------------------------- a document with outline + assets */
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i += 1) doc.addPage([595, 842]);

  const outlines = doc.context.obj({ Type: "Outlines", Count: 6 });
  doc.catalog.set(PDFName.of("Outlines"), doc.context.register(outlines));

  const fontFile = doc.context.stream(new Uint8Array([0, 1, 2, 3]), {
    Type: "FontFile2",
    Length1: 4,
  });
  const descriptor = doc.context.obj({
    Type: "FontDescriptor",
    FontName: "Helvetica",
    FontFile2: doc.context.register(fontFile),
  });
  doc.context.register(descriptor);

  // A descriptor without an embedded program must not be counted.
  const bareDescriptor = doc.context.obj({ Type: "FontDescriptor", FontName: "Times" });
  doc.context.register(bareDescriptor);

  const image = doc.context.stream(new Uint8Array([0, 0, 0]), {
    Type: "XObject",
    Subtype: "Image",
    Width: 1,
    Height: 1,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
  });
  doc.context.register(image);

  const bytes = await doc.save();
  const report = await inspectPdf(bytes);

  check(report.pages === 4, "page count read back", report.pages);
  check(report.outlineItems === 6, "outline item count read back", report.outlineItems);
  check(report.embeddedFonts === 1, "only descriptors with an embedded program count", report.embeddedFonts);
  check(report.images === 1, "image XObject counted", report.images);
  check(report.bytes === bytes.byteLength, "byte length reported", report.bytes);

  /* -------------------------------------------- a bare document (no outline) */
  const bareDoc = await PDFDocument.create();
  bareDoc.addPage([595, 842]);
  const bareReport = await inspectPdf(await bareDoc.save());

  check(bareReport.pages === 1, "single page", bareReport.pages);
  check(bareReport.outlineItems === 0, "no outline -> 0 items", bareReport.outlineItems);
  check(bareReport.embeddedFonts === 0, "no fonts", bareReport.embeddedFonts);
  check(bareReport.images === 0, "no images", bareReport.images);

  /* ------------------------------------------------ negative outline count */
  const neg = await PDFDocument.create();
  neg.addPage([595, 842]);
  neg.catalog.set(
    PDFName.of("Outlines"),
    neg.context.register(neg.context.obj({ Type: "Outlines", Count: -5 })),
  );
  const negReport = await inspectPdf(await neg.save());
  check(negReport.outlineItems === 5, "collapsed outlines report an absolute count", negReport.outlineItems);

  if (failures > 0) {
    console.error(`\n${failures} ASSERTION(S) FAILED`);
    process.exitCode = 1;
  } else {
    console.log("\nINSPECT TESTS PASSED");
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
