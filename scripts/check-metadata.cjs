/* Repository / release metadata checks used locally and in CI. */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
let failures = 0;

function check(condition, message) {
  if (condition) {
    console.log("ok:", message);
  } else {
    failures += 1;
    console.error("FAIL:", message);
  }
}

function readJson(name) {
  const bytes = fs.readFileSync(path.join(root, name));
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new Error(`${name} has a UTF-8 BOM`);
  }
  return JSON.parse(bytes.toString("utf8"));
}

try {
  const manifest = readJson("manifest.json");
  const pkg = readJson("package.json");
  const versions = readJson("versions.json");

  for (const file of ["main.js", "styles.css", "README.md", "README.zh-CN.md", "LICENSE", "CHANGELOG.md"]) {
    check(fs.existsSync(path.join(root, file)), `required file exists: ${file}`);
  }

  check(pkg.version === manifest.version, `package.json and manifest.json versions match (${manifest.version})`);
  check(versions[manifest.version] === manifest.minAppVersion, "versions.json has the release entry with matching minAppVersion");
  check(manifest.author && manifest.author !== "You", "manifest author is not the placeholder 'You'");
  check(typeof manifest.id === "string" && /^[a-z0-9-]+$/.test(manifest.id), "manifest id is lowercase kebab-case");
  check(manifest.isDesktopOnly === true, "manifest marks the plugin desktop-only");
  check(Boolean(manifest.description) && manifest.description.length <= 250, "manifest description is present and <= 250 chars");

  const mainBytes = fs.readFileSync(path.join(root, "main.js"));
  check(mainBytes.length > 10000, "main.js looks like a built bundle");
  check(mainBytes.includes("Elegant PDF Export"), "main.js carries the build banner");

  console.log(`\nMetadata OK: ${manifest.name} ${manifest.version} (min Obsidian ${manifest.minAppVersion})`);
} catch (error) {
  failures += 1;
  console.error("Metadata check threw:", error.message);
}

if (failures > 0) {
  console.error(`\n${failures} METADATA CHECK(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log("METADATA CHECKS PASSED");
}
