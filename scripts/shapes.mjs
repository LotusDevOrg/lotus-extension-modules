// SPDX-License-Identifier: MIT
// The shapes a file of src/modules/ is made of (npm run lint). Syntax only:
// what a value is when the code runs is read from how it is WRITTEN, never
// from its type, which can say something else. What has no shape here is
// refused, whether or not somebody thought of it.
//
// Outside functions:
//   import { … } from …; types; functions (function f() {…}, const f = () => …);
//   constants written out: a text, a number, true, false, a regular expression
//   without g or y, or a list or an object of those with `as const`;
//   the module itself: const name: SiteModule = { … }, with its own fields;
//   in index.ts, the list of the modules.
// So nothing a module holds can change from one scan to the next.
//
// In functions: the statements and expressions of KINDS. A list, a Set or a
// Map is changed only by the function that made it (madeHere, scripts/lint.mjs).
import ts from 'typescript';
import { descriptionProblems } from '../harness/description.mjs';
import { NUMBERED, platformProblem } from '../harness/networks.mjs';

const K = ts.SyntaxKind;
export const CHANGES = 'doc/MIGRATE-1-TO-2.md shows the same module before and after.';
const WHERE = 'doc/SITE-MODULES.md, "How a module is written"';

/** The expression inside parentheses, `as`, `satisfies`, `<T>` and `!`. */
export function unwrap(node) {
    let n = node;
    while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n) || ts.isSatisfiesExpression(n))) n = n.expression;
    return n;
}

/** The literal text of a string literal (or a template without substitutions), unwrapped, else null. */
export function literal(node) {
    const n = unwrap(node);
    if (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))) return n.text;
    return null;
}

/** The key a property name stands for: its text, the literal of a computed name, or null for a computed name that is not a literal. */
export function keyOfName(name) {
    if (!name) return null;
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
    if (ts.isComputedPropertyName(name)) {
        const e = unwrap(name.expression);
        return e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isNumericLiteral(e)) ? e.text : null;
    }
    return null;
}

const isFunction = (n) => (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && !n.asteriskToken;
const modifiersOf = (n) => (ts.canHaveModifiers(n) ? (ts.getModifiers(n) ?? []) : []);
const isDefault = (n) => modifiersOf(n).some((m) => m.kind === K.DefaultKeyword);

/** Is it a value written out: 'a', 1, true, /a/, or (`inside` an `as const`) a list or an object of those? */
function writtenOut(n, inside = false) {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n) || n.kind === K.TrueKeyword || n.kind === K.FalseKeyword) return true;
    if (ts.isPrefixUnaryExpression(n)) return n.operator === K.MinusToken && ts.isNumericLiteral(n.operand);
    if (ts.isRegularExpressionLiteral(n)) return !/[gy]/.test(n.text.slice(n.text.lastIndexOf('/') + 1));
    if (!inside) return ts.isAsExpression(n) && ts.isConstTypeReference(n.type) && (ts.isArrayLiteralExpression(n.expression) || ts.isObjectLiteralExpression(n.expression)) && writtenOut(n.expression, true);
    if (ts.isArrayLiteralExpression(n)) return n.elements.every((e) => writtenOut(e, true));
    if (!ts.isObjectLiteralExpression(n)) return false;
    const names = new Set();
    return n.properties.every((p) => {
        if (!ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name) || names.has(p.name.text) || p.name.text === '__proto__') return false;
        names.add(p.name.text);
        return writtenOut(p.initializer, true);
    });
}

const CONSTANT = (name) =>
    `${name}: outside functions, a constant is a text, a number, true, false, a regular expression without g or y, or a list or an object of those written out in full and followed by 'as const', with no type and no 'satisfies'. Make a Set, a Map or a list that changes inside the function that uses it; to look a name up in a list: NAMES.some((n) => n === name). (${WHERE})`;
const OUTSIDE = `outside functions a module has imports, types, functions, constants written out and its SiteModule object: put the rest in a function. (${WHERE})`;

const FIELD = {
    text: (v) => ts.isStringLiteral(v),
    list: (v) => ts.isArrayLiteralExpression(v) && v.elements.every((e) => ts.isStringLiteral(e)),
    version: (v) => (ts.isIdentifier(v) && v.text === 'SDK_VERSION') || (ts.isNumericLiteral(v) && v.text === '2'),
    // Its text is read where it is written, and checked, in scripts/lint.mjs.
    selector: (v) => ts.isStringLiteral(v) || ts.isIdentifier(v) || ts.isPropertyAccessExpression(v),
    function: (v) => isFunction(v),
};
const FORM = {
    text: 'write it here, between quotes. The extension reads it from the text of the file, without running it.',
    list: "write it here, as a list of texts between quotes: ['https://…']. The extension reads it from the text of the file, without running it.",
    version: 'write sdk: SDK_VERSION.',
    selector: 'write the selector as text between quotes, or as a constant of the file (const SEL = { … } as const).',
    function: 'write the function here: name(…) { … }.',
};
/** The fields of a module, and the form of each. */
const FIELDS = { sdk: 'version', id: 'text', label: 'text', platform: 'text', origins: 'list', matches: 'list', scan: 'function', itemSelector: 'selector', scanItem: 'function', scanPage: 'function' };

/** const name: SiteModule = { … } */
export function isSiteModule(d) {
    return ts.isIdentifier(d.name) && d.type?.getText() === 'SiteModule' && !!d.initializer && ts.isObjectLiteralExpression(d.initializer);
}

/** Its fields, each in its form, and then what they say (harness/description.mjs). */
function siteModule(obj, add) {
    const fields = new Map();
    let formed = true;
    const wrong = (node, message) => {
        formed = false;
        add(node, message);
    };
    for (const p of obj.properties) {
        const name = p.name && !ts.isComputedPropertyName(p.name) ? p.name.text : null;
        if (name === null) wrong(p, `…: write the fields of a module out in its object, each under its name. (${WHERE})`);
        else if (!Object.hasOwn(FIELDS, name)) wrong(p, `${name}: a module has the fields ${Object.keys(FIELDS).join(', ')}, and no other. (sdk/index.ts, SiteModule)`);
        else if (fields.has(name)) wrong(p, `${name}: written twice. Leave one.`);
        else if (ts.isMethodDeclaration(p) ? FIELDS[name] !== 'function' || p.asteriskToken : !ts.isPropertyAssignment(p) || !FIELD[FIELDS[name]](p.initializer)) {
            // The same words for 'skylog' as RankPlatform: how the network is written.
            const text = name === 'platform' && ts.isPropertyAssignment(p) ? literal(p.initializer) : null;
            wrong(p, (text !== null && platformProblem(text)) || `${name}: ${FORM[FIELDS[name]]} (${WHERE})`);
        }
        fields.set(name, p);
    }
    if (!formed) return;
    const { id, label, platform, origins, matches } = saysOf(obj);
    for (const [field, why] of descriptionProblems({ id, label, platform, origins, matches, has: [...fields.keys()] })) add(fields.get(field) ?? obj, why);
}

/** What a module says about itself, as it is written: {id, label, platform} texts, {origins, matches} lists of texts; undefined where it is written otherwise. */
export function saysOf(obj) {
    const out = {};
    for (const p of obj.properties) {
        const name = keyOfName(p.name);
        if (!ts.isPropertyAssignment(p) || !Object.hasOwn(FIELDS, name)) continue;
        const v = p.initializer;
        if (FIELDS[name] === 'text' && FIELD.text(v)) out[name] = v.text;
        if (FIELDS[name] === 'list' && FIELD.list(v)) out[name] = v.elements.map((e) => e.text);
    }
    return out;
}

/** A const of the file. */
function constant(d, { rel, imported }, add) {
    if (!ts.isIdentifier(d.name)) return add(d, `const { … } = …: outside functions, give each constant its own name. (${WHERE})`);
    const name = d.name.text;
    const v = d.initializer;
    const type = d.type?.getText().replace(/\s+/g, ' ');
    if (isSiteModule(d)) return siteModule(d.initializer, add);
    if (rel === INDEX && name === 'MODULES') {
        if (type !== 'readonly SiteModule[]' || !v || !ts.isArrayLiteralExpression(v) || !v.elements.every((e) => ts.isIdentifier(e) && imported.has(e.text))) add(d, LIST);
        return;
    }
    if (v && isFunction(v)) {
        if (d.type) add(d, `${name}: leave out the type of a function, and give its parameters theirs. (${WHERE})`);
        return;
    }
    if (d.type || !v || !writtenOut(v)) add(d, CONSTANT(name));
}

const LIST = `MODULES: the list of the modules is written export const MODULES: readonly SiteModule[] = [twitter, …], with names that are imported in this file.`;
export const INDEX = 'src/modules/index.ts';

/** What is written outside functions. `rel`: the path of the file. */
export function fileShape(sf, rel, add) {
    const consts = sf.statements.flatMap((s) => (ts.isVariableStatement(s) ? [...s.declarationList.declarations] : []));
    if (rel === INDEX && !consts.some((d) => d.name.getText(sf) === 'MODULES')) add(sf, LIST);
    for (const d of consts.filter(isSiteModule).slice(1)) add(d, `${d.name.text}: a file holds one module. Give this one a file of its own.`);
    const imported = new Set(sf.statements.filter(ts.isImportDeclaration).flatMap((s) => (s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) ? s.importClause.namedBindings.elements.map((e) => e.name.text) : [])));
    for (const s of sf.statements) {
        if (isDefault(s) || ts.isExportAssignment(s)) add(s, `export default: give it a name, and write export in front of it. (${WHERE})`);
        else if (ts.isImportDeclaration(s)) {
            const c = s.importClause;
            if (!c || c.name || !c.namedBindings || !ts.isNamedImports(c.namedBindings) || s.attributes) add(s, `import …: write import { … } from './file'. (${WHERE})`);
        } else if (ts.isExportDeclaration(s)) add(s, `export { … }, export *: write export in front of what the file exports. (${WHERE})`);
        else if (ts.isFunctionDeclaration(s) && s.name && s.body && !s.asteriskToken) continue;
        else if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEmptyStatement(s)) continue;
        else if (ts.isVariableStatement(s)) {
            if ((s.declarationList.flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) add(s, `let, var, using outside a function: a module keeps nothing from one scan to the next. Use const, or declare it in the function. (${WHERE})`);
            else for (const d of s.declarationList.declarations) constant(d, { rel, imported }, add);
        } else if (ts.isClassLike(s)) add(s, 'class: a module is plain functions and constants.');
        else add(s, kindProblem(s) ?? OUTSIDE);
    }
}

// ── in functions ────────────────────────────────────────────────────────

/** What a module's code is made of. */
const KINDS = new Set([
    K.SourceFile, K.ImportDeclaration, K.ImportClause, K.NamedImports, K.ImportSpecifier, K.EndOfFileToken,
    // statements
    K.Block, K.VariableStatement, K.VariableDeclarationList, K.VariableDeclaration, K.FunctionDeclaration, K.ExpressionStatement, K.EmptyStatement, K.IfStatement, K.ForStatement, K.ForOfStatement,
    K.WhileStatement, K.ContinueStatement, K.BreakStatement, K.ReturnStatement, K.SwitchStatement, K.CaseBlock, K.CaseClause, K.DefaultClause, K.TryStatement, K.CatchClause,
    // names and patterns
    K.Identifier, K.Parameter, K.BindingElement, K.ObjectBindingPattern, K.ArrayBindingPattern,
    // values
    K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.NumericLiteral, K.RegularExpressionLiteral, K.TrueKeyword, K.FalseKeyword, K.NullKeyword, K.TemplateExpression, K.TemplateHead, K.TemplateSpan,
    K.TemplateMiddle, K.TemplateTail, K.ArrayLiteralExpression, K.ObjectLiteralExpression, K.PropertyAssignment, K.ShorthandPropertyAssignment, K.SpreadAssignment, K.SpreadElement, K.OmittedExpression,
    K.ComputedPropertyName, K.MethodDeclaration, K.ArrowFunction, K.FunctionExpression,
    // expressions
    K.PropertyAccessExpression, K.ElementAccessExpression, K.CallExpression, K.NewExpression, K.ParenthesizedExpression, K.PrefixUnaryExpression, K.PostfixUnaryExpression, K.BinaryExpression,
    K.ConditionalExpression, K.TypeOfExpression, K.AsExpression, K.NonNullExpression,
    // words in front of a declaration
    K.ExportKeyword,
]);
/** Refused with words of their own (fileShape, scripts/lint.mjs). */
const SAID = new Set([K.ClassDeclaration, K.ClassExpression, K.ThisKeyword, K.AwaitExpression, K.AsyncKeyword, K.AwaitKeyword, K.GetAccessor, K.SetAccessor, K.TypeAssertionExpression, K.WithStatement, K.DebuggerStatement,
    K.DefaultKeyword, K.ExportAssignment, K.ExportDeclaration, K.NamedExports, K.ExportSpecifier, K.NamespaceExport, K.NamespaceImport, K.ImportEqualsDeclaration, K.DeclareKeyword]);

const NAMED = { [K.SatisfiesExpression]: 'satisfies', [K.InKeyword]: 'in', [K.InstanceOfKeyword]: 'instanceof', [K.TaggedTemplateExpression]: 'name`…`', [K.EnumDeclaration]: 'enum', [K.ModuleDeclaration]: 'namespace', [K.ForInStatement]: 'for … in', [K.DeleteExpression]: 'delete' };

/** Why a form of code is refused, or null. */
export function kindProblem(node) {
    // Signs (=>, +, ??, …), not words.
    if (node.kind >= K.FirstPunctuation && node.kind <= K.LastPunctuation) return node.kind === K.AsteriskToken && ts.isFunctionLike(node.parent) ? `function*: return a list. (${WHERE})` : null;
    if (KINDS.has(node.kind) || SAID.has(node.kind)) return null;
    return `${NAMED[node.kind] ?? K[node.kind]}: this form is not one a module is written with: functions, const, let, if, for … of, while, switch, try, return, and plain expressions. (${WHERE})`;
}

// ── version 1 of the interface ──────────────────────────────────────────

/**
 * What a module written for version 1 has to change. `old`: nothing else is
 * worth saying before that.
 */
export function versionOne(sf) {
    const said = [];
    let old = false;
    const visit = (node) => {
        if (ts.isObjectLiteralExpression(node)) {
            const named = new Map(node.properties.map((p) => [keyOfName(p.name), p]));
            const has = (n) => named.has(n);
            if (has('scan') && has('matches') && !has('sdk') && !node.properties.some(ts.isSpreadAssignment)) {
                old = true;
                said.unshift([node, `this module is written for version 1 of the interface, and this repository has version 2: add sdk: SDK_VERSION; scan is given a Page and answers with PageElements. ${CHANGES}`]);
                const p = named.get('platform');
                const text = p && ts.isPropertyAssignment(p) ? literal(p.initializer) : null;
                const why = text === null ? null : platformProblem(text);
                if (why) said.push([p, why]);
            }
            if (has('target') && (has('anchor') || has('container'))) {
                said.push([named.get('target'), `target, label: the extension reads what the vote is on from the item's own link, and writes the words. Return link: that <a href>, inside container, and authorLink when the item shows its author. ${CHANGES}`]);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return { old, said };
}

/** The networks with a number in the SDK: those of harness/networks.mjs, and a pull request of a module adds none. */
export function numbered(sf, add) {
    const visit = (node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'RANK_PLATFORMS') {
            const list = unwrap(node.initializer);
            const names = list && ts.isArrayLiteralExpression(list) ? list.elements.map((e) => (ts.isStringLiteral(e) ? e.text : null)) : [null];
            const more = names.filter((n) => n !== null && !NUMBERED.includes(n));
            for (const n of more) add(node, `RANK_PLATFORMS holds the networks that have a number, and a pull request of a module does not change it: take '${n}' out. In the module: ${platformProblem(`new:${n}`) ?? `platform: 'new:${n}'. (doc/MIGRATE-1-TO-2.md)`}`);
            if (!more.length && names.join() !== NUMBERED.join()) add(node, `RANK_PLATFORMS: written out here, the same list as in harness/networks.mjs: ${NUMBERED.join(', ')}.`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
}
