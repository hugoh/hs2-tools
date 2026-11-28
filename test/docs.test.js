const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");

const SPOON = `
"use strict";
/** Secret helper. */
function hidden() {}

/**
 * @typedef {object} Entry
 * @property {string} id the identifier
 */

/**
 * Does <b>demo</b> things.
 * @namespace Demo
 */
const Demo = {
  /** Seconds between runs. */
  interval: 5,
  /**
   * Starts it.
   * @param {Entry} entry what to start
   */
  start(entry) {},
};
module.exports = Demo;
`;

function build(t, init, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.writeFileSync(path.join(dir, "init.js"), init);
  fs.writeFileSync(
    path.join(dir, "spoon.json"),
    JSON.stringify({
      name: "Demo",
      author: "a",
      version: "0.0.0",
      description: "A <demo>",
    }),
  );
  execFileSync(process.execPath, [BIN, "docs"], {
    cwd: dir,
    env: { ...process.env, GITHUB_REPOSITORY: "", ...env },
    stdio: "pipe",
  });
  return fs.readFileSync(path.join(dir, "docs", "index.html"), "utf8");
}

test("documents the exported object and its types, not private code", (t) => {
  const html = build(t, SPOON);
  for (const text of [
    "<title>Demo",
    "Seconds between runs.",
    "Starts it.",
    "what to start",
    "the identifier",
  ]) {
    assert.ok(html.includes(text), `missing ${text}`);
  }
  assert.ok(!html.includes("Secret helper"));
});

test("escapes the manifest and shows no version", (t) => {
  const html = build(t, SPOON);
  assert.ok(html.includes("A &lt;demo&gt;"));
  assert.ok(!html.includes("0.0.0"));
});

test("links to the latest release when built in GitHub Actions", (t) => {
  assert.ok(!build(t, SPOON).includes("releases/latest"));
  assert.ok(
    build(t, SPOON, { GITHUB_REPOSITORY: "o/Demo.spoon2" }).includes(
      "https://github.com/o/Demo.spoon2/releases/latest",
    ),
  );
});

test("fails when no namespace carries the spoon's name", (t) => {
  assert.throws(() => build(t, "module.exports = {};"), /@namespace Demo/);
});
