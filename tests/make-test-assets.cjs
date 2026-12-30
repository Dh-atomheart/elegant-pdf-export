/* Generates the PNG fixtures used by the export test note. */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

/* ------------------------------------------------------------ PNG encoder */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, pixelAt) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixelAt(x, y);
      const i = row + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------------------------------------------------------------- helpers */

const COLORS = [
  [231, 76, 60], [230, 126, 34], [241, 196, 15], [46, 204, 113],
  [26, 188, 156], [52, 152, 219], [155, 89, 182], [149, 165, 166],
  [192, 57, 43], [41, 128, 185],
];

const BLACK = [17, 24, 39];
const WHITE = [255, 255, 255];

function insideBorder(x, y, width, height, thickness = 8) {
  return x < thickness || y < thickness || x >= width - thickness || y >= height - thickness;
}

/* ------------------------------------------------------------------ wide */

function widePixel(width, height) {
  const barWidth = width / COLORS.length;
  return (x, y) => {
    if (insideBorder(x, y, width, height)) return BLACK;
    // green corner marker / magenta corner marker prove the full frame rendered
    if (x >= 24 && x < 104 && y >= 24 && y < 104) return [22, 163, 74];
    if (x >= width - 104 && x < width - 24 && y >= height - 104 && y < height - 24) return [219, 39, 119];
    if (y < height * 0.62) {
      const index = Math.min(COLORS.length - 1, Math.floor(x / barWidth));
      return COLORS[index];
    }
    // bottom band: light checkerboard
    const cell = 40;
    const dark = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
    return dark ? [226, 232, 240] : [248, 250, 252];
  };
}

/* ------------------------------------------------------------------ tall */

function tallPixel(width, height) {
  return (x, y) => {
    if (insideBorder(x, y, width, height)) return BLACK;
    if (y < 96) return [22, 163, 74]; // top marker
    if (y > height - 96) return [219, 39, 119]; // bottom marker
    const band = 150;
    if (Math.floor(y / band) % 2 === 0) return [238, 242, 255];
    if (y % 600 < 24) return [239, 68, 68]; // red ruler line
    const center = Math.abs(x - width / 2);
    if (center < 3) return [148, 163, 184];
    return WHITE;
  };
}

/* ------------------------------------------------------------------ icon */

function iconPixel(width, height) {
  return (x, y) => {
    if (insideBorder(x, y, width, height, 10)) return WHITE;
    const dot = (x - width / 2) ** 2 + (y - height / 3) ** 2;
    if (dot < 40 * 40) return WHITE;
    if (Math.abs(x - y) < 14) return BLACK;
    return [245, 158, 11];
  };
}

/* ------------------------------------------------------------------ main */

const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: node make-test-assets.cjs <output-dir>");
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const files = [
  ["wide.png", 1600, 500, widePixel(1600, 500)],
  ["tall.png", 500, 2400, tallPixel(500, 2400)],
  ["icon.png", 240, 240, iconPixel(240, 240)],
];

for (const [name, width, height, pixelAt] of files) {
  const png = encodePng(width, height, pixelAt);
  const target = path.join(outDir, name);
  fs.writeFileSync(target, png);
  console.log(`${name}: ${width}×${height}, ${(png.length / 1024).toFixed(1)} KB -> ${target}`);
}
