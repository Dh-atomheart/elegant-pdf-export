/* Smoke test: load the built bundle with stubbed obsidian/electron. */
const Module = require("module");
const path = require("path");

const obsidianStub = new Proxy(
  {},
  {
    get: (_target, prop) => {
      // Every Obsidian export becomes a harmless class/function placeholder.
      if (prop === "loadMermaid") return async () => ({ render: async () => ({ svg: "" }) });
      return class Placeholder {};
    },
  },
);

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return obsidianStub;
  if (request === "electron") return { remote: undefined, shell: undefined };
  return originalLoad.call(this, request, parent, isMain);
};

let exported;
try {
  exported = require(path.resolve(__dirname, "..", "main.js"));
} catch (error) {
  console.error("BUNDLE LOAD FAILED:", error);
  process.exit(1);
}

console.log("typeof module.exports:", typeof exported);
console.log("keys:", Object.keys(exported));

const PluginClass = exported.default ?? exported;
console.log("typeof plugin class:", typeof PluginClass);
console.log("has onload:", typeof PluginClass.prototype?.onload === "function");
console.log("has onunload:", typeof PluginClass.prototype?.onunload === "function");

if (typeof PluginClass !== "function" || typeof PluginClass.prototype.onload !== "function") {
  console.error("SMOKE TEST FAILED: plugin class/onload missing");
  process.exit(1);
}

console.log("\nSMOKE TEST PASSED");
