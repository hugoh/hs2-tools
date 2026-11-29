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

test("the shared Biome config formats with two spaces", () => {
  const config = JSON.parse(read("config", "biome.base.json"));
  assert.equal(config.formatter.indentWidth, 2);
  assert.ok(config.files.includes.includes("!docs"));
});

test("the new-spoon templates extend the shared configs", () => {
  const tsconfig = JSON.parse(read("overlay", "tsconfig.json.tmpl"));
  assert.equal(
    tsconfig.extends,
    "./node_modules/hs2-tools/config/tsconfig.base.json",
  );
  assert.equal(tsconfig.compilerOptions, undefined);
  assert.ok(tsconfig.include.includes("init.js"));
  const biome = JSON.parse(read("overlay", "biome.json.tmpl"));
  assert.deepEqual(biome.extends, [
    "./node_modules/hs2-tools/config/biome.base.json",
  ]);
});

test("the shared configs are published", () => {
  const { files } = JSON.parse(read("package.json"));
  assert.ok(files.includes("config"));
});

test("the shared Biome config leaves vendored files as they were copied", () => {
  const config = JSON.parse(read("config", "biome.base.json"));
  assert.ok(config.files.includes.includes("!lib/vendor"));
});
