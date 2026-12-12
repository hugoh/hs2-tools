const fs = require("node:fs");
const path = require("node:path");

const KIT = path.join(__dirname, "..", "runtime", "hs2-kit.js");
const TARGET = path.join("lib", "vendor", "hs2-kit.js");
const NOTICE =
  "// Vendored by `hs2-spoon vendor` from @hugoha/hs2-tools. Do not edit: run it again.\n";

/**
 * Copies the shared runtime into a Spoon's lib/vendor/, or with `check` only
 * says whether the copy there is current.
 * @param {{ check?: boolean }} [options]
 */
function vendorKit({ check = false } = {}) {
  const wanted = NOTICE + fs.readFileSync(KIT, "utf8");
  if (check) {
    const current = fs.existsSync(TARGET)
      ? fs.readFileSync(TARGET, "utf8")
      : null;
    if (current === null)
      throw new Error(`${TARGET} is missing: run hs2-spoon vendor`);
    if (current !== wanted) {
      throw new Error(`${TARGET} is out of date: run hs2-spoon vendor`);
    }
    return;
  }
  fs.mkdirSync(path.dirname(TARGET), { recursive: true });
  fs.writeFileSync(TARGET, wanted);
}

module.exports = { vendorKit };
