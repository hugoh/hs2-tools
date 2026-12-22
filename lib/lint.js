const fs = require("node:fs");
const ts = require("typescript");

/** Set from spoon.json by hs.spoons.load(), so an export of the same name is replaced. */
const RESERVED = ["name", "author", "description", "version"];
const LIFECYCLE = ["init", "start", "stop", "shutdown"];
const BINDING_CALLBACKS = ["pressed", "released", "repeat"];
const SEMVER =
  /^\s*(0|[1-9]\d*)(\.(0|[1-9]\d*)){0,2}(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?\s*$/;

/** hs.* functions that start something running, which a Spoon does in start(), not at load. */
const STARTERS =
  /^(doEvery|doAfter|doUntil|bind|new|on|watch|create\w*|start|show|alert)$/;

/**
 * Checks spoon.json against what hs.spoons.load() accepts.
 * @param {string} text the file's contents
 * @returns {string[]} problems
 */
function lintManifest(text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch (error) {
    return [`spoon.json: not valid JSON (${error.message})`];
  }
  const problems = [];
  for (const key of ["name", "author", "version", "description"]) {
    if (typeof manifest[key] !== "string" || !manifest[key].trim())
      problems.push(`spoon.json: "${key}" must be a non-empty string`);
  }
  if (
    typeof manifest.name === "string" &&
    !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(manifest.name)
  )
    problems.push(
      `spoon.json: "name" ${JSON.stringify(manifest.name)} is not a valid Spoon name`,
    );
  const minimum = manifest.minimumHSVersion;
  if (
    minimum !== undefined &&
    !(typeof minimum === "string" && SEMVER.test(minimum))
  )
    problems.push(
      'spoon.json: "minimumHSVersion" must be a Semantic Versioning version',
    );
  return problems;
}

/** The name of a property key, or null when it is computed. */
function keyName(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

/** Whether `node` is `hs`, or a property access or call chain that starts at it. */
function rootedAtHs(node) {
  let current = node;
  for (;;) {
    if (ts.isIdentifier(current)) return current.text === "hs";
    if (
      ts.isPropertyAccessExpression(current) ||
      ts.isCallExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isParenthesizedExpression(current)
    )
      current = current.expression;
    else return false;
  }
}

/** Calls at the top level of the file, outside any function. */
function topLevelCalls(sourceFile) {
  const calls = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  for (const statement of sourceFile.statements) visit(statement);
  return calls;
}

/**
 * Checks init.js is structured the way Hammerspoon 2 expects of a Spoon.
 * @param {string} text the file's contents
 * @param {string} [file]
 * @returns {string[]} problems
 */
function lintInit(text, file = "init.js") {
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const problems = [];
  const report = (node, message) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    problems.push(`${file}:${line + 1}: ${message}`);
  };

  /** @type {Map<string, ts.Node>} top-level const/let initializers and functions, by name */
  const declared = new Map();
  for (const statement of sourceFile.statements) {
    if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer)
          declared.set(d.name.text, d.initializer);
    if (ts.isFunctionDeclaration(statement) && statement.name)
      declared.set(statement.name.text, statement);
  }

  // module.exports = <object literal, or a variable holding one>, once, at the top level.
  /** @type {ts.BinaryExpression[]} */
  const assignments = [];
  const find = (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      ts.isIdentifier(node.left.expression) &&
      node.left.expression.text === "module" &&
      node.left.name.text === "exports"
    )
      assignments.push(node);
    ts.forEachChild(node, find);
  };
  find(sourceFile);

  if (assignments.length === 0) {
    problems.push(`${file}: never sets module.exports`);
    return problems;
  }
  if (assignments.length > 1)
    report(assignments[1], "module.exports is set more than once");
  // Directly, or as `const spoon = module.exports = {...}`.
  let outer = assignments[0].parent;
  while (ts.isVariableDeclaration(outer) || ts.isVariableDeclarationList(outer))
    outer = outer.parent;
  const topLevel = ts.isSourceFile(outer.parent);
  if (!topLevel) report(assignments[0], "set module.exports at the top level");

  let value = assignments[0].right;
  if (ts.isIdentifier(value)) value = declared.get(value.text) ?? value;
  // `const spoon = module.exports = {...}`
  if (ts.isBinaryExpression(value)) value = value.right;
  if (!ts.isObjectLiteralExpression(value)) {
    report(
      assignments[0],
      "module.exports must be an object, set from an object literal",
    );
    return problems;
  }

  /** @type {Map<string, ts.ObjectLiteralElementLike>} */
  const members = new Map();
  for (const member of value.properties) {
    const name = member.name && keyName(member.name);
    if (ts.isSpreadAssignment(member) || name === null) {
      report(
        member,
        "export this by name, so it can be checked and documented",
      );
      continue;
    }
    members.set(name, member);
    if (RESERVED.includes(name))
      report(
        member,
        `don't export "${name}": hs.spoons.load() sets it from spoon.json, replacing this`,
      );
  }

  const isFunction = (member) => {
    if (ts.isMethodDeclaration(member)) return true;
    let target = ts.isPropertyAssignment(member) ? member.initializer : null;
    if (ts.isShorthandPropertyAssignment(member))
      target = declared.get(member.name.text);
    if (target && ts.isIdentifier(target))
      target = declared.get(target.text) ?? target;
    return target === null || target === undefined
      ? true // can't tell: don't guess
      : ts.isFunctionLike(target) ||
          ts.isIdentifier(target) ||
          ts.isCallExpression(target);
  };
  for (const name of LIFECYCLE) {
    const member = members.get(name);
    if (member && !isFunction(member))
      report(member, `${name} must be a function`);
  }
  if (members.has("start") && !members.has("stop"))
    report(members.get("start"), "a Spoon with start() needs a stop()");

  // bindings: each action is a function, or an object with pressed, released or repeat.
  const bindings = members.get("bindings");
  /** @type {Set<string> | null} */
  let actions = null;
  if (bindings && ts.isPropertyAssignment(bindings)) {
    let list = bindings.initializer;
    if (ts.isIdentifier(list)) list = declared.get(list.text) ?? list;
    if (ts.isObjectLiteralExpression(list)) {
      actions = new Set();
      for (const action of list.properties) {
        const name = action.name && keyName(action.name);
        if (name === null || name === undefined) continue;
        actions.add(name);
        if (
          ts.isPropertyAssignment(action) &&
          ts.isObjectLiteralExpression(action.initializer)
        ) {
          const keys = action.initializer.properties.map(
            (p) => p.name && keyName(p.name),
          );
          if (!keys.some((k) => BINDING_CALLBACKS.includes(k)))
            report(
              action,
              `binding "${name}" needs pressed, released or repeat`,
            );
        }
      }
    }
  }
  const defaults = members.get("defaultHotkeys");
  if (defaults && !bindings)
    report(
      defaults,
      "defaultHotkeys needs bindings, which it suggests keys for",
    );
  if (defaults && actions && ts.isPropertyAssignment(defaults)) {
    let list = defaults.initializer;
    if (ts.isIdentifier(list)) list = declared.get(list.text) ?? list;
    if (ts.isObjectLiteralExpression(list))
      for (const entry of list.properties) {
        const name = entry.name && keyName(entry.name);
        if (name && !actions.has(name))
          report(
            entry,
            `defaultHotkeys has "${name}", which is not in bindings`,
          );
      }
  }

  // Nothing starts at load: timers, watchers, hotkeys and UI belong in start().
  for (const call of topLevelCalls(sourceFile)) {
    const callee = call.expression;
    if (
      ts.isPropertyAccessExpression(callee) &&
      rootedAtHs(callee) &&
      STARTERS.test(callee.name.text)
    )
      report(
        call,
        `${callee.getText()}() runs when init.js loads: do it in start() instead`,
      );
    else if (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === "start" &&
      rootedAtHs(callee.expression)
    )
      report(
        call,
        "starts something when init.js loads: do it in start() instead",
      );
  }
  return problems;
}

/** Checks ./spoon.json and ./init.js, and throws if either has a problem. */
function lintSpoon() {
  const problems = [
    ...lintManifest(fs.readFileSync("spoon.json", "utf8")),
    ...lintInit(fs.readFileSync("init.js", "utf8")),
  ];
  if (problems.length)
    throw new Error(`\n${problems.map((p) => `  ${p}`).join("\n")}`);
}

module.exports = { lintInit, lintManifest, lintSpoon };
