const path = require("node:path");
const ts = require("typescript");

/**
 * @typedef {object} Tag
 * @property {string} tag the tag, with its "@"
 * @property {string} content
 */

/**
 * @typedef {object} Parameter
 * @property {string} name
 * @property {boolean} optional
 * @property {string} type
 * @property {string} summary
 */

/**
 * @typedef {object} Member A variable or a method of the Spoon.
 * @property {string} name
 * @property {boolean} method
 * @property {string} type a variable's type, or a method's return type
 * @property {string} summary
 * @property {Tag[]} tags
 * @property {string} [defaultValue] a literal initial value
 * @property {Parameter[]} parameters
 * @property {string} returns what a method returns, in words
 */

/**
 * @typedef {object} Property
 * @property {string} name
 * @property {string} type
 * @property {string} summary
 */

/**
 * @typedef {object} TypeEntry A type the Spoon's JSDoc declares.
 * @property {string} name
 * @property {string} summary
 * @property {Property[]} properties empty unless it is an object type
 * @property {string} alias the type, for anything but an object type
 */

/**
 * @typedef {object} Api
 * @property {string} summary the description of the exported object
 * @property {Member[]} members
 * @property {TypeEntry[]} types
 */

/** Tags that have a place of their own on the page, or none. */
const NOT_SHOWN = new Set([
  "param",
  "returns",
  "return",
  "type",
  "typedef",
  "callback",
  "property",
  "prop",
  "namespace",
  "template",
  "this",
  "satisfies",
  "overload",
]);

const byName = (a, b) => a.name.localeCompare(b.name);

/** The text of a comment, which is a string or a list of parts. */
const commentText = (comment) =>
  (typeof comment === "string"
    ? comment
    : ts.displayPartsToString(comment ?? [])
  ).trim();

/** The JSDoc tags of a symbol or signature, as the page shows them. */
const blockTags = (tags) =>
  tags
    .filter(({ name }) => !NOT_SHOWN.has(name))
    .map(({ name, text }) => ({
      tag: `@${name}`,
      content: ts.displayPartsToString(text ?? []).trim(),
    }));

/**
 * The tag `@name` of a JSDoc comment, with its text.
 * @param {readonly ts.JSDocTagInfo[]} tags
 * @param {string[]} names
 */
const tagText = (tags, ...names) => {
  const found = tags.find(({ name }) => names.includes(name));
  return found ? ts.displayPartsToString(found.text ?? []).trim() : "";
};

/** `@returns {T} what` has the text "what"; a bare `@returns what` has all of it. */
const returnsText = (tags) => tagText(tags, "returns", "return");

/**
 * The description of a `@param name text` tag, from its parts.
 * @param {readonly ts.JSDocTagInfo[]} tags
 * @param {string} name
 */
function paramText(tags, name) {
  const tag = tags.find(
    ({ name: tagName, text }) =>
      tagName === "param" && text?.[0]?.text === name,
  );
  return tag
    ? ts
        .displayPartsToString(tag.text.slice(1))
        .replace(/^\s*-?\s*/, "")
        .trim()
    : "";
}

/** The `module.exports = X` assignment of a source file, if it has one. */
function findExport(sf) {
  for (const statement of sf.statements) {
    const expression = ts.isExpressionStatement(statement)
      ? statement.expression
      : null;
    if (
      expression &&
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      expression.left.getText(sf) === "module.exports"
    ) {
      return { statement, value: expression.right };
    }
  }
  return null;
}

/** Whether a node is a value that reads well as a default: a literal, `-1`, `[]`, `{}`. */
const isSimple = (node) =>
  !!node &&
  (ts.isNumericLiteral(node) ||
    ts.isStringLiteralLike(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand)) ||
    (ts.isArrayLiteralExpression(node) && node.elements.every(isSimple)) ||
    (ts.isObjectLiteralExpression(node) && node.properties.length === 0));

/**
 * Reads the API of the object that a Spoon's init.js exports, from its JSDoc and
 * the TypeScript types in it, with the TypeScript compiler.
 * @param {string} file the Spoon's init.js
 * @param {string} name the Spoon's name
 * @returns {Api}
 */
function extractApi(file, name) {
  const program = ts.createProgram([path.resolve(file)], {
    target: ts.ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts"],
    module: ts.ModuleKind.CommonJS,
    types: [],
    allowJs: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(path.resolve(file));
  const exported = sf && findExport(sf);
  const fail = () => {
    throw new Error(
      `init.js exports nothing to document: tag the exported object with @namespace ${name}`,
    );
  };
  if (!exported) fail();

  const spoonType = checker.getTypeAtLocation(exported.value);
  // The comment is on the variable's statement, or, for an object written in
  // place, on the assignment.
  const symbol = checker.getSymbolAtLocation(exported.value);
  const declaration = symbol?.valueDeclaration;
  const holder = declaration
    ? (ts.findAncestor(declaration, ts.isVariableStatement) ?? declaration)
    : exported.statement;
  const docs = holder.jsDoc ?? [];
  const tagged = docs.some((doc) =>
    doc.tags?.some((tag) => tag.tagName.text === "namespace"),
  );
  const properties = checker.getPropertiesOfType(spoonType);
  if (!tagged || !properties.length) fail();

  const here = exported.value;
  const typeText = (type, location) =>
    checker
      .typeToString(
        type,
        location,
        ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias,
      )
      .replace(/;\s*\}/g, " }");
  /** What the author wrote as a type in JSDoc, which keeps aliases such as Partial<Record<…>>. */
  const written = (node) => {
    const type = node && ts.getJSDocType(node);
    return type?.getText();
  };

  const members = properties.map((property) => {
    const declared = property.valueDeclaration ?? property.declarations?.[0];
    const type = checker.getTypeOfSymbolAtLocation(property, declared ?? here);
    const signatures = type.getCallSignatures();
    if (signatures.length) {
      const signature = signatures[0];
      const tags = signature.getJsDocTags();
      const returned = signature.getReturnType();
      const writtenReturn =
        declared && ts.getJSDocReturnType(declared)?.getText();
      return {
        name: property.name,
        method: true,
        // A method that ends with `return Spoon` has the whole shape of the Spoon
        // as its return type: say the Spoon's name instead.
        type:
          writtenReturn ??
          (returned === spoonType
            ? name
            : typeText(returned, declared ?? here)),
        summary: ts
          .displayPartsToString(signature.getDocumentationComment(checker))
          .trim(),
        tags: blockTags(tags),
        returns: returnsText(tags),
        parameters: signature.getParameters().map((parameter) => {
          const node = parameter.valueDeclaration;
          const jsdoc = node && ts.getJSDocParameterTags(node)[0];
          return {
            name: parameter.name,
            optional:
              !!jsdoc?.isBracketed ||
              (node &&
                ts.isParameter(node) &&
                (!!node.questionToken || !!node.initializer)),
            type:
              jsdoc?.typeExpression?.type.getText() ??
              typeText(
                checker.getTypeOfSymbolAtLocation(parameter, node ?? here),
                node ?? here,
              ),
            summary: paramText(tags, parameter.name),
          };
        }),
      };
    }
    const initializer =
      declared && ts.isPropertyAssignment(declared)
        ? declared.initializer
        : undefined;
    return {
      name: property.name,
      method: false,
      type: written(declared) ?? typeText(type, declared ?? here),
      summary: ts
        .displayPartsToString(property.getDocumentationComment(checker))
        .trim(),
      tags: blockTags(property.getJsDocTags()),
      ...(isSimple(initializer) &&
        initializer.getText().length <= 40 && {
          defaultValue: initializer.getText(),
        }),
      parameters: [],
      returns: "",
    };
  });

  /** @type {TypeEntry[]} */
  const types = [];
  const visit = (node) => {
    for (const doc of node.jsDoc ?? []) {
      for (const tag of doc.tags ?? []) {
        if (ts.isJSDocTypedefTag(tag) || ts.isJSDocCallbackTag(tag)) {
          const entry = {
            name: tag.name?.text ?? tag.fullName?.getText(),
            summary: commentText(tag.comment),
            properties: [],
            alias: "",
          };
          const expression = tag.typeExpression;
          const literal =
            expression &&
            !ts.isJSDocCallbackTag(tag) &&
            ts.isTypeLiteralNode(expression.type ?? expression)
              ? (expression.type ?? expression)
              : null;
          if (expression && ts.isJSDocTypeLiteral(expression)) {
            // @typedef {object} Name, then @property tags
            entry.properties = (expression.jsDocPropertyTags ?? []).map(
              (property) => ({
                name: property.name.getText(),
                type: property.typeExpression?.type.getText() ?? "any",
                summary: commentText(property.comment),
              }),
            );
          } else if (literal) {
            // @typedef {{ a: string }} Name
            entry.properties = literal.members
              .filter((member) => member.name)
              .map((member) => ({
                name: member.name.getText(),
                type: member.type?.getText() ?? "any",
                summary: commentText(member.jsDoc?.at(-1)?.comment),
              }));
          } else if (ts.isJSDocCallbackTag(tag)) {
            // @callback Name, then @param and @returns tags
            const parameters = (expression?.parameters ?? [])
              .map(
                (p) =>
                  `${p.name.getText()}${p.isBracketed ? "?" : ""}: ${p.typeExpression?.type.getText() ?? "any"}`,
              )
              .join(", ");
            const returned = expression?.type?.typeExpression?.type.getText();
            entry.alias = `(${parameters}) => ${returned ?? "any"}`;
          } else if (expression) {
            entry.alias = expression.type.getText();
          } else {
            const alias = tag.name && checker.getSymbolAtLocation(tag.name);
            entry.alias = alias
              ? typeText(checker.getDeclaredTypeOfSymbol(alias), sf)
              : "any";
          }
          entry.properties.sort(byName);
          types.push(entry);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  return {
    summary: docs
      .map((doc) => commentText(doc.comment))
      .filter(Boolean)
      .join("\n\n"),
    members: members.sort(byName),
    types: types.sort(
      (a, b) => Number(!!a.alias) - Number(!!b.alias) || byName(a, b),
    ),
  };
}

module.exports = { extractApi };
