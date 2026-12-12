const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

test("the shared tsconfig holds the compiler options a spoon is checked with", () => {
  const { compilerOptions, include } = JSON.parse(
    read("config", "tsconfig.base.json"),
  );
  assert.equal(compilerOptions.strict, true);
  assert.equal(compilerOptions.checkJs, true);
  assert.deepEqual(compilerOptions.types, []);
  assert.equal(include, undefined, "each spoon says what it includes");
});

test("the new-spoon tsconfig extends the shared one", () => {
  const tsconfig = JSON.parse(read("overlay", "tsconfig.json.tmpl"));
  assert.equal(
    tsconfig.extends,
    "./node_modules/@hugoha/hs2-tools/config/tsconfig.base.json",
  );
  assert.equal(tsconfig.compilerOptions, undefined);
  assert.ok(tsconfig.include.includes("init.js"));
});

test("the new-spoon Biome config stands alone and leaves vendored files as copied", () => {
  const biome = JSON.parse(read("overlay", "biome.json.tmpl"));
  // Biome runs before `npm ci`, so it cannot extend a file in node_modules.
  assert.equal(biome.extends, undefined);
  assert.equal(biome.formatter.indentWidth, 2);
  assert.ok(biome.files.includes.includes("!lib/vendor"));
});

test("the shared configs are published", () => {
  const { files } = JSON.parse(read("package.json"));
  assert.ok(files.includes("config"));
});
