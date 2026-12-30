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

const MANIFEST = {
  name: "Demo",
  author: "a",
  version: "0.0.0",
  description: "A <demo>",
};

/** The text of a page, without the syntax highlighter's markup. */
const plain = (html) => html.split(/<[^>]+>/).join("");

/** The same, with the characters that HTML escapes. */
const decoded = (html) =>
  plain(html).replaceAll("&lt;", "<").replaceAll("&gt;", ">");

function build(t, init, env = {}, manifest = MANIFEST, readme = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spoon-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.writeFileSync(path.join(dir, "init.js"), init);
  fs.writeFileSync(path.join(dir, "spoon.json"), JSON.stringify(manifest));
  if (readme !== null) fs.writeFileSync(path.join(dir, "README.md"), readme);
  execFileSync(process.execPath, [BIN, "docs"], {
    cwd: dir,
    env: { ...process.env, GITHUB_REPOSITORY: "", ...env },
    stdio: "pipe",
  });
  const pages = (folder) =>
    fs
      .readdirSync(folder, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory()
          ? pages(path.join(folder, entry.name))
          : [path.join(folder, entry.name)],
      )
      .filter((file) => file.endsWith(".html"));
  const html = fs.readFileSync(path.join(dir, "docs", "index.html"), "utf8");
  const api = path.join(dir, "docs", "api", "index.html");
  return Object.assign(new String(html), {
    api: fs.existsSync(api) ? fs.readFileSync(api, "utf8") : null,
    all: pages(path.join(dir, "docs"))
      .map((file) => fs.readFileSync(file, "utf8"))
      .join("\n"),
  });
}

test("documents the exported object and its types, not private code", (t) => {
  const html = build(t, SPOON).all;
  for (const text of [
    "<title>Demo.spoon2",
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

test("fails when init.js exports nothing to document", (t) => {
  assert.throws(() => build(t, "module.exports = {};"), /exports nothing/);
});

test("asks for the @namespace tag when the exported object has none", (t) => {
  assert.throws(
    () =>
      build(
        t,
        `
/** Does things. */
const Demo = {
  /** Starts it. */
  start() {},
};
module.exports = Demo;
`,
      ),
    /@namespace Demo/,
  );
});

test("names the exported object after the spoon", (t) => {
  const html = build(t, SPOON).all;
  assert.ok(html.includes("Demo"));
  assert.ok(!html.includes("export="));
  assert.ok(!html.includes("export_"));
});

test("shows the spoon's name as the return type of a chaining method", (t) => {
  const html = build(
    t,
    `
/**
 * @namespace Demo
 */
const Demo = {
  /** Seconds between runs. */
  interval: 5,
  /** Starts it. */
  start() {
    return Demo;
  },
  /** Stops it. */
  stop() {
    return Demo;
  },
};
module.exports = Demo;
`,
  ).all;
  assert.ok(plain(html).includes("Demo.start(): Demo"));
  assert.ok(!plain(html).includes("): {"));
});

test("reads TypeScript types in JSDoc", (t) => {
  const html = build(
    t,
    `
/**
 * @namespace Demo
 */
const Demo = {
  /**
   * @param {(value: number) => boolean} isValid the check
   * @param {{ a?: string, b: number }} options the options
   */
  set(isValid, options) {},
};
module.exports = Demo;
`,
  ).all;
  assert.ok(html.includes("the check"));
  assert.ok(html.includes("the options"));
});

test("says on the page that this is a Hammerspoon 2 spoon", (t) => {
  const body = build(t, SPOON).split(/<body[^>]*>/)[1];
  assert.match(
    body,
    /A Spoon for <a href="https:\/\/github\.com\/Hammerspoon\/Hammerspoon2">Hammerspoon 2<\/a>\./,
  );
  assert.ok(!body.includes("Hammerspoon 1"));
  assert.ok(!body.includes("or later"));
});

test("names the oldest Hammerspoon 2 the manifest allows", (t) => {
  const manifest = {
    name: "Demo",
    author: "a",
    version: "0.0.0",
    description: "d",
    minimumHSVersion: "1.0.0-beta.4",
  };
  const body = build(t, SPOON, {}, manifest).split(/<body[^>]*>/)[1];
  assert.ok(body.includes("Requires 1.0.0-beta.4 or later"));
});

test("lays out one page with anchored variables, methods and types", (t) => {
  const html = build(t, SPOON);
  assert.equal(html.all.match(/<h1[ >]/g).length, 2); // the page and 404.html
  for (const id of ["interval", "start", "Entry"]) {
    assert.match(String(html), new RegExp(`<h3 id="?${id}"?[ >]`));
  }
  for (const text of [
    "Variables",
    "Methods",
    "Types",
    "Demo.interval: number = 5",
    "Demo.start(entry: Entry)",
  ]) {
    assert.ok(plain(String(html)).includes(text), `missing ${text}`);
  }
});

test("highlights signatures and tabulates parameters and properties", (t) => {
  const html = String(build(t, SPOON));
  assert.match(html, /class="language-ts highlight"/);
  assert.match(html, /<th>Parameter<\/th>\s*<th>Type<\/th>/);
  assert.match(html, /<th>Property<\/th>\s*<th>Type<\/th>/);
  assert.match(html, /class="admonition info"/);
});

test("does not repeat the @namespace name after the description", (t) => {
  const text = plain(String(build(t, SPOON)));
  assert.ok(!/demo things\.\s+Demo\s/.test(text));
});

test("labels entries with their kind and links the types it documents", (t) => {
  const html = String(build(t, SPOON));
  for (const [kind, id] of [
    ["var", "interval"],
    ["method", "start"],
    ["type", "Entry"],
  ]) {
    assert.match(
      html,
      new RegExp(`<h3 id="?${id}"?><span class="badge badge-${kind}">`),
    );
  }
  assert.match(html, /<td><code><a href="#Entry">Entry<\/a><\/code><\/td>/);
  assert.match(html, /href="?(\.\/)?badges\.css/);
});

const README =
  "# Demo\n\nInstall Demo from the [latest release](https://example.com/r).\n\n## Configure\n\nSet `interval` first.\n";

test("without a README the API is the only page", (t) => {
  const html = build(t, SPOON);
  assert.equal(html.api, null);
  assert.ok(String(html).includes("Seconds between runs."));
});

test("with a README, it is the home page and the API is at /api/", (t) => {
  const html = build(t, SPOON, {}, MANIFEST, README);
  assert.ok(String(html).includes("Install Demo from the"));
  assert.ok(String(html).includes("Set"));
  assert.ok(!String(html).includes("Seconds between runs."));
  assert.ok(html.api.includes("Seconds between runs."));
  assert.ok(html.api.includes("what to start"));
  assert.ok(!html.api.includes("Install Demo from the"));
});

test("with a README, each page links to the other in the navigation", (t) => {
  const html = build(t, SPOON, {}, MANIFEST, README);
  assert.match(String(html), /<a href="\.\/api\/" class="md-nav__link">/);
  assert.match(html.api, /<a href="\.\/\.\." class="md-nav__link">/);
  for (const page of [String(html), html.api]) {
    assert.match(plain(page), /Overview/);
    assert.match(plain(page), /\bAPI\b/);
  }
});

test("the API page is titled as the API when there is a README", (t) => {
  const html = build(t, SPOON, {}, MANIFEST, README);
  assert.match(plain(html.api), /Demo\.spoon2 API/);
  assert.ok(html.api.includes("A Spoon for"));
});

test("titles the pages Name.spoon2, and code keeps the bare name", (t) => {
  const h1 = (html) => plain(String(html).match(/<h1[^>]*>.*?<\/h1>/s)[0]);
  const alone = build(t, SPOON);
  assert.match(h1(alone), /^Demo\.spoon2/);
  assert.ok(plain(String(alone)).includes("Demo.start("));

  const html = build(t, SPOON, {}, MANIFEST, README);
  assert.match(h1(html), /^Demo\.spoon2/);
  assert.match(String(html), /<title>[^<]*Demo\.spoon2</);
  assert.ok(String(html).includes("Install Demo from the"));
});

test("keeps a README heading that is more than the name", (t) => {
  const html = build(t, SPOON, {}, MANIFEST, "# Demo for all\n\nHi.\n");
  assert.match(String(html), /<h1[^>]*>Demo for all/);
});

test("a README with a broken link fails the build", (t) => {
  assert.throws(
    () => build(t, SPOON, {}, MANIFEST, "# Demo\n\n[x](nowhere.md)\n"),
    /./,
  );
});

test("types a getter and describes it", (t) => {
  const html = decoded(
    String(
      build(
        t,
        `
/**
 * @namespace Demo
 */
const Demo = {
  /** The names to watch. */
  get names() {
    return ["a"];
  },
};
module.exports = Demo;
`,
      ),
    ),
  );
  assert.ok(html.includes("Demo.names: string[]"));
  assert.ok(html.includes("The names to watch."));
});

test("documents a type alias and a callback", (t) => {
  const html = decoded(
    String(
      build(
        t,
        `
/** @typedef {string | number} Id How an entry is named. */

/**
 * @callback Check
 * @param {Id} id
 * @returns {boolean}
 */

/**
 * @namespace Demo
 */
const Demo = {
  /**
   * @param {Check} check
   * @param {Id} [id] the entry to check
   */
  run(check, id) {},
};
module.exports = Demo;
`,
      ),
    ),
  );
  assert.ok(html.includes("type Id = string | number"));
  assert.ok(html.includes("How an entry is named."));
  assert.ok(html.includes("type Check = (id: Id) => boolean"));
  assert.ok(html.includes("Demo.run(check: Check, id?: Id)"));
});

test("keeps the type an author wrote instead of expanding it", (t) => {
  const html = decoded(
    String(
      build(
        t,
        `
/**
 * @namespace Demo
 */
const Demo = {
  /** The sources. @type {Partial<Record<string, number>>} */
  sources: {},
};
module.exports = Demo;
`,
      ),
    ),
  );
  assert.ok(html.includes("Demo.sources: Partial<Record<string, number>>"));
});
