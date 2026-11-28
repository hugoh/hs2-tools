#!/usr/bin/env node

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildDocs } = require("../lib/docs.js");

const SHIPPED = ["init.js", "lib", "README.md", "LICENSE"];
const SYNCED = ["lib/log.js"];

/** Writes Name.spoon2.zip holding Name.spoon2/, with $VERSION in its spoon.json. */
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

/** Copies the shared files into the spoon, or with --check, fails if they differ. */
function sync(check) {
  for (const file of SYNCED) {
    const source = path.join(__dirname, "..", file);
    if (!check) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(source, file);
    } else if (
      !fs.existsSync(file) ||
      !fs.readFileSync(file).equals(fs.readFileSync(source))
    ) {
      throw new Error(`${file} differs from hs2-tools; run hs2-spoon sync`);
    }
  }
}

const [command, ...args] = process.argv.slice(2);
const commands = {
  docs: buildDocs,
  package: packageSpoon,
  sync: () => sync(args.includes("--check")),
};
if (!Object.hasOwn(commands, command ?? "")) {
  console.error(`usage: hs2-spoon <${Object.keys(commands).join("|")}>`);
  process.exit(2);
}
Promise.resolve()
  .then(commands[command])
  .catch((error) => {
    console.error(`hs2-spoon ${command}: ${error.message}`);
    process.exit(1);
  });
