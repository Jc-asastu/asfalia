'use strict';

// El hero muestra el ESCALON de cobertura que fijo el circuito, nunca un ratio:
// el cliente no tiene montos con que calcularlo, y no debe intentarlo.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const file = path.join(__dirname, 'Landing.tsx');
const source = fs.readFileSync(file, 'utf8');
const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

let tierFn;
let badge;
const divisions = [];
const identifiers = new Set();

function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'tierText') tierFn = node.getText(tree);
  if (ts.isJsxElement(node)) {
    const cls = node.openingElement.attributes.properties.find(
      (a) => ts.isJsxAttribute(a) && a.name.getText(tree) === 'className',
    );
    if (cls && cls.initializer?.getText(tree).includes('tier-badge')) badge = node.getText(tree);
  }
  if (ts.isIdentifier(node)) identifiers.add(node.text);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.SlashToken) {
    divisions.push(node.getText(tree));
  }
  ts.forEachChild(node, visit);
}
visit(tree);

function tierText(tier) {
  assert.ok(tierFn, 'Landing must declare function tierText');
  const code = ts.transpileModule(`${tierFn}\nglobalThis.tierText = tierText;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const context = {};
  vm.runInNewContext(code, context, { timeout: 1000 });
  return context.tierText(tier);
}

test('the hero badge reads the on-chain coverageTier', () => {
  assert.ok(badge, 'a JSX element with className tier-badge must exist');
  assert.match(badge, /coverageTier/);
  assert.match(badge, /tierText\(/);
});

test('tierText renders a floor (>=tier%), and null for tier 0 (not solvent)', () => {
  assert.equal(tierText(110), '≥110%');
  assert.equal(tierText(150), '≥150%');
  assert.equal(tierText(0), null);
});

test('Landing computes no ratio from assets or liabilities', () => {
  for (const id of identifiers) assert.doesNotMatch(id, /ratio/i, id);
  for (const d of divisions) assert.doesNotMatch(d, /asset|liabilit|cents|commitment/i, d);
});
