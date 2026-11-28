const test = require("node:test");
const assert = require("node:assert/strict");
const { createLog } = require("../lib/log.js");

function capture(t) {
  const lines = [];
  for (const method of ["debug", "info", "warn", "error"]) {
    t.mock.method(console, method, (line) => lines.push([method, line]));
  }
  return lines;
}

test("messages carry the spoon's name", (t) => {
  const lines = capture(t);
  createLog("Demo").info("hello");
  assert.deepEqual(lines, [["info", "[Demo] hello"]]);
});

test("debug is silent by default, and the level can be changed", (t) => {
  const lines = capture(t);
  const log = createLog("Demo");
  log.debug("hidden");
  log.level = "debug";
  log.debug("shown");
  log.level = "error";
  log.warn("hidden");
  log.error("bad");
  assert.deepEqual(lines, [
    ["debug", "[Demo] shown"],
    ["error", "[Demo] bad"],
  ]);
});
