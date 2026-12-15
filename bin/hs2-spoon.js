#!/usr/bin/env node

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildDocs } = require("../lib/docs.js");
const { lintSpoon } = require("../lib/lint.js");
const { newSpoon } = require("../lib/new.js");
const { emitTypes } = require("../lib/types.js");
const { vendorKit } = require("../lib/vendor.js");

const SHIPPED = ["init.js", "lib", "README.md", "LICENSE"];

/**
 * Writes Name.spoon2.zip holding Name.spoon2/, with $VERSION in its spoon.json and
 * the type declarations (init.d.ts) built from init.js.
 */
function packageSpoon() {
  const version = process.env.VERSION;
  if (!version) throw new Error("VERSION is not set");
  const manifest = JSON.parse(fs.readFileSync("spoon.json", "utf8"));
  const bundle = `${manifest.name}.spoon2`;
  const zip = path.resolve(`${bundle}.zip`);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "hs2-spoon-"));
  try {
    const root = path.join(stage, bundle);
    fs.mkdirSync(root);
    for (const file of SHIPPED.filter((f) => fs.existsSync(f))) {
      fs.cpSync(file, path.join(root, file), { recursive: true });
    }
    emitTypes(manifest.name, root);
    fs.writeFileSync(
      path.join(root, "spoon.json"),
      `${JSON.stringify({ ...manifest, version }, null, 2)}\n`,
    );
    fs.rmSync(zip, { force: true });
    execFileSync("zip", ["-qrX", zip, bundle], { cwd: stage });
  } finally {
    fs.rmSync(stage, { recursive: true });
  }
}

const USAGE =
  'usage: hs2-spoon <docs|lint|package|vendor [--check]|new Name "description">';

function create([name, description]) {
  if (!/^[A-Za-z]\w*$/.test(name ?? "") || !description) throw new Error(USAGE);
  newSpoon(name, description);
  console.log(
    "Next: npm install, to write the package-lock.json that tests need.",
  );
}

const [command, ...args] = process.argv.slice(2);
const commands = {
  docs: buildDocs,
  lint: lintSpoon,
  package: packageSpoon,
  new: () => create(args),
  vendor: () => vendorKit({ check: args.includes("--check") }),
};
if (!Object.hasOwn(commands, command ?? "")) {
  console.error(USAGE);
  process.exit(2);
}
Promise.resolve()
  .then(commands[command])
  .catch((error) => {
    console.error(`hs2-spoon ${command}: ${error.message}`);
    process.exit(1);
  });
