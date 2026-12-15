const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BIN = path.join(__dirname, "..", "bin", "hs2-spoon.js");

// What `npm install` gives a Spoon: TypeScript 7, which `package` builds init.d.ts with.
const TSC = path.join(
  __dirname,
  "..",
  "node_modules",
  "typescript7",
  "bin",
  "tsc",
);

function fixture(t, files, { typescript = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  if (typescript) {
    fs.mkdirSync(path.join(dir, "node_modules", ".bin"), { recursive: true });
    fs.symlinkSync(TSC, path.join(dir, "node_modules", ".bin", "tsc"));
  }
  return dir;
}

const SPOON =
  "const Demo = {\n  start() {\n    return Demo;\n  },\n};\nmodule.exports = Demo;\n";

const MANIFEST = JSON.stringify({
  name: "Demo",
  author: "a",
  version: "0.0.0",
  description: "d",
});
const run = (dir, args, env = {}) =>
  execFileSync(process.execPath, [BIN, ...args], {
    cwd: dir,
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: "pipe",
  });
const entries = (dir) =>
  execFileSync("unzip", ["-Z1", "Demo.spoon2.zip"], {
    cwd: dir,
    encoding: "utf8",
  })
    .split("\n")
    .filter((entry) => entry && !entry.endsWith("/"))
    .sort();

test("package zips only the shipped files under Name.spoon2/", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js": SPOON,
    "lib/helper.js": "",
    "README.md": "",
    LICENSE: "",
    "package.json": "{}",
    "test/a.test.js": "",
    "node_modules/x/index.js": "",
  });
  run(dir, ["package"], { VERSION: "1.2.3" });
  assert.deepEqual(
    entries(dir),
    [
      "LICENSE",
      "README.md",
      "init.d.ts",
      "init.js",
      "lib/helper.js",
      "spoon.json",
    ].map((f) => `Demo.spoon2/${f}`),
  );
});

test("package stamps $VERSION into the zipped manifest only", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": SPOON });
  run(dir, ["package"], { VERSION: "1.2.3" });
  const zipped = execFileSync(
    "unzip",
    ["-p", "Demo.spoon2.zip", "Demo.spoon2/spoon.json"],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(JSON.parse(zipped).version, "1.2.3");
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, "spoon.json"), "utf8")).version,
    "0.0.0",
  );
});

test("package replaces an earlier zip instead of adding to it", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js": SPOON,
    "lib/old.js": "",
  });
  run(dir, ["package"], { VERSION: "1.0.0" });
  fs.rmSync(path.join(dir, "lib"), { recursive: true });
  run(dir, ["package"], { VERSION: "1.0.1" });
  assert.deepEqual(entries(dir), [
    "Demo.spoon2/init.d.ts",
    "Demo.spoon2/init.js",
    "Demo.spoon2/spoon.json",
  ]);
});

test("package refuses to run without a version", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": SPOON });
  assert.throws(() => run(dir, ["package"], { VERSION: "" }), /VERSION/);
});

const unzipped = (dir, file) =>
  execFileSync("unzip", ["-p", "Demo.spoon2.zip", `Demo.spoon2/${file}`], {
    cwd: dir,
    encoding: "utf8",
  });

test("package ships init.d.ts, which registers the Spoon with hs.spoons", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js":
      "/** Demo. @namespace Demo */\nconst Demo = {\n  /** Seconds. @type {number} */\n  interval: 30,\n  start() {\n    return Demo;\n  },\n};\nmodule.exports = Demo;\n",
  });
  run(dir, ["package"], { VERSION: "1.0.0" });
  const types = unzipped(dir, "init.d.ts");
  assert.match(types, /^export = Demo;$/m);
  assert.match(types, /interval: number;/);
  assert.match(types, /start\(\)/);
  assert.match(
    types,
    /interface HSSpoons \{ "Demo": HSSpoonOf<typeof Demo> \}/,
  );
  assert.match(
    types,
    /namespace hs\.spoons \{ const Demo: HSSpoons\["Demo"\] \}/,
  );
});

test("package ships the declarations of the files init.js requires", (t) => {
  const dir = fixture(t, {
    "spoon.json": MANIFEST,
    "init.js":
      'const { twice } = require("./lib/twice.js");\nconst Demo = {\n  twice,\n};\nmodule.exports = Demo;\n',
    "lib/twice.js": "/** @param {number} n */\nexports.twice = (n) => n * 2;\n",
  });
  run(dir, ["package"], { VERSION: "1.0.0" });
  assert.deepEqual(
    entries(dir).filter((f) => f.endsWith(".d.ts")),
    ["Demo.spoon2/init.d.ts", "Demo.spoon2/lib/twice.d.ts"],
  );
});

test("package fails, naming what to do, when init.js does not set module.exports", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": "" });
  assert.throws(
    () => run(dir, ["package"], { VERSION: "1.0.0" }),
    /module\.exports|export =/,
  );
});

test("package fails when TypeScript is not installed", (t) => {
  const dir = fixture(
    t,
    { "spoon.json": MANIFEST, "init.js": SPOON },
    { typescript: false },
  );
  assert.throws(
    () => run(dir, ["package"], { VERSION: "1.0.0" }),
    /typescript is not installed/,
  );
});

const CHAIN = `
/** @namespace Demo */
const Demo = {
  /** Seconds. @type {number} */
  interval: 30,
  /** Starts it. */
  start() {
    return Demo;
  },
  /** Stops it. */
  stop() {
    return Demo;
  },
  /** Starts, or stops. */
  toggle() {
    return running() ? Demo.stop() : Demo.start();
  },
  /** Says so. */
  show: () => note("x"),
  /** Not the Spoon. */
  count() {
    return 3;
  },
  /** Sometimes the Spoon. */
  maybe() {
    return Math.random() > 0.5 ? Demo : null;
  },
  /** Starts again. */
  restart() {
    Demo.stop();
    return Demo.start();
  },
};
function running() {
  return true;
}
function note(text) {
  return Demo;
}
module.exports = Demo;
`;

const declared = (dir) => unzipped(dir, "init.d.ts");

test("package types a method that returns the Spoon, directly or through another, as the Spoon", (t) => {
  const dir = fixture(t, { "spoon.json": MANIFEST, "init.js": CHAIN });
  run(dir, ["package"], { VERSION: "1.0.0" });
  const types = declared(dir);
  for (const member of ["start", "stop", "toggle", "restart"])
    assert.match(types, new RegExp(`${member}\\(\\): typeof Demo;`), member);
  assert.match(types, /show: \(\) => typeof Demo;/);
  assert.match(types, /count\(\): number;/);
  assert.ok(!types.includes("elided"));
  // One that only sometimes returns the Spoon is not claimed to.
  assert.doesNotMatch(types, /maybe\(\): typeof Demo/);
});

const HAMMERSPOON = (extra = "") =>
  `interface HSSpoons {}\ntype HSSpoonOf<T> = T;\n${extra}`;
const withHammerspoon = (t, declarations, init = SPOON) =>
  fixture(t, {
    "spoon.json": MANIFEST,
    "init.js": init,
    "node_modules/hs2-mock/types/hammerspoon.d.ts": declarations,
  });

test("package checks init.d.ts against the Hammerspoon 2 types the Spoon is tested with", (t) => {
  const dir = withHammerspoon(t, HAMMERSPOON());
  run(dir, ["package"], { VERSION: "1.0.0" });
  assert.match(declared(dir), /export = Demo;/);
});

test("package fails, naming the fix, when hs2-mock's types predate HSSpoonOf", (t) => {
  const dir = withHammerspoon(t, "interface HSTimer {}\n");
  assert.throws(
    () => run(dir, ["package"], { VERSION: "1.0.0" }),
    /update hs2-mock to 0\.12\.0/,
  );
});

test("package fails when init.d.ts names a type that is not in scope for whoever installs it", (t) => {
  const dir = withHammerspoon(
    t,
    HAMMERSPOON(),
    "const Demo = {\n  /** @type {Local[]} */\n  items: [],\n};\n/** @typedef {{ a: number }} Local */\nmodule.exports = Demo;\n".replace(
      "/** @typedef {{ a: number }} Local */\n",
      "",
    ),
  );
  assert.throws(
    () => run(dir, ["package"], { VERSION: "1.0.0" }),
    /does not compile.*Local/s,
  );
});
