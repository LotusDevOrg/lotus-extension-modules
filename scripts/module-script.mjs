// SPDX-License-Identifier: MIT
// Modules as one script for the browser, made of nothing but the text the
// lint has read. The developer extension and the playground are built with it.
//
// Two programs read a module: TypeScript, which the lint uses, and the
// bundler. A text they read in two ways would pass the lint as one thing and
// run as another. So there are three walls, one behind the other. None of them
// sees everything, and what one lets through can still stop at the next:
//
//   1. The lint refuses the texts known to be read in two ways (scripts/lint.mjs).
//   2. The bundler never sees a file. It gets the JavaScript that TypeScript
//      writes from the text the lint has read, and where an import leads is
//      answered here, among those texts: no other file and no setting beside a
//      module (package.json, tsconfig.json) has a say.
//   3. The finished script is read once more, as it goes to the browser, and
//      refused when it names what the lint does not let a module name.
//
// Nothing of a module runs here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { plainLine } from '../harness/plain.mjs';
import { GLOBALS, LANGUAGE, SDK_GLOBALS, SDK_LANGUAGE, fieldMessage, ownName } from './allowed.mjs';
import { fileProblem, lintSource } from './lint.mjs';
import { optionsFor } from './options.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const toPosix = (p) => p.split(path.sep).join('/');

export class ModuleError extends Error {}
const refuse = (problems) => {
    throw new ModuleError(problems.map(plainLine).join('\n'));
};

// ── what is read ────────────────────────────────────────────────────────

/** Every file of src/ and sdk/, by its path from `dir`. Anything but a plain .ts file is refused. */
function read(dir) {
    const files = new Map();
    const problems = [];
    for (const top of ['sdk', 'src']) {
        if (!fs.lstatSync(path.join(dir, top)).isDirectory()) refuse([`${top}: not a directory`]);
        for (const e of fs.readdirSync(path.join(dir, top), { recursive: true, withFileTypes: true })) {
            if (e.isDirectory()) continue;
            const file = path.join(e.parentPath, e.name);
            const rel = toPosix(path.relative(dir, file));
            const bad = e.isFile() ? fileProblem(rel) : 'not a regular file';
            if (bad) problems.push(`${rel}: ${bad}`);
            else files.set(rel, fs.readFileSync(file, 'utf8'));
        }
    }
    if (problems.length) refuse(problems);
    return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** What there is to build from, for a watcher: another text when a file changed. */
export function textsNow(dir = root) {
    try {
        return JSON.stringify([...read(dir)]);
    } catch (e) {
        return String(e); // (a file that has no place there, or one that is being written)
    }
}

const accepted = new Map(); // dir -> the texts of the last time, when the lint found nothing

/** The files of src/ and sdk/, read once and accepted by the lint. `say` hears of a check that takes its time. */
export function checkedFiles(dir = root, say = () => {}) {
    const files = read(dir);
    const texts = JSON.stringify([...files]);
    if (accepted.get(dir) === texts) return files;
    const problems = [];
    let said = Date.now();
    for (const [rel, text] of files) {
        if (Date.now() - said > 3000) {
            say(`  still checking: ${rel}`);
            said = Date.now();
        }
        for (const p of lintSource(rel, text, dir)) problems.push(`${rel}:${p.line}: ${p.message}`);
    }
    if (problems.length) refuse(problems);
    accepted.set(dir, texts);
    return files;
}

// ── what is built of it ─────────────────────────────────────────────────

/** The JavaScript TypeScript writes from a file: no types, no comments, every statement closed. */
function javascript(rel, text) {
    const { outputText, sourceMapText, diagnostics } = ts.transpileModule(text, {
        fileName: path.posix.basename(rel),
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, isolatedModules: true, removeComments: true, sourceMap: true, inlineSources: true },
    });
    if (diagnostics?.length) refuse(diagnostics.map((d) => `${rel}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`));
    const map = Buffer.from(JSON.stringify({ ...JSON.parse(sourceMapText), sources: [rel] })).toString('base64');
    return `${outputText.replace(/\/\/# sourceMappingURL=\S*\s*$/, '')}//# sourceMappingURL=data:application/json;base64,${map}\n`;
}

const PLACE = 'lotus-checked';
const START = 'start';

/** The files, and nothing else, for the bundler. */
function onlyThese(files, start) {
    const at = (rel) => path.join(root, rel);
    const back = (file) => toPosix(path.relative(root, file));
    const host = { fileExists: (f) => files.has(back(f)), readFile: (f) => files.get(back(f)), directoryExists: () => true };
    return {
        name: PLACE,
        setup(b) {
            b.onResolve({ filter: /.*/ }, ({ path: spec, importer, kind }) => {
                if (kind === 'entry-point') return { path: START, namespace: PLACE };
                const to = importer === START ? spec : ts.resolveModuleName(spec, at(importer), optionsFor(root), host).resolvedModule?.resolvedFileName;
                const rel = importer === START ? spec : to && back(path.resolve(root, to));
                return files.has(rel) ? { path: rel, namespace: PLACE } : { errors: [{ text: plainLine(`${importer}: imports ${spec}: a module imports only 'lotus-site-sdk' and files of src/modules`) }] };
            });
            b.onLoad({ filter: /.*/ }, ({ path: rel }) => ({ contents: rel === START ? start : javascript(rel, files.get(rel)), loader: 'js' }));
        },
    };
}

/**
 * One script that puts the constant `name` of `file` where the other scripts
 * of the page's extension find it: globalThis[as]. `files`: checkedFiles().
 * Returns its text and the files it is made of.
 */
export async function moduleScript(files, { file, name, as, sourcemap = 'inline' }) {
    let r;
    try {
        r = await build({
            entryPoints: [START],
            outfile: 'module.js',
            bundle: true,
            write: false,
            metafile: true,
            format: 'iife',
            // As the tests run it, and as a module of JavaScript runs.
            banner: { js: '"use strict";' },
            target: 'es2022',
            charset: 'utf8',
            legalComments: 'none',
            ignoreAnnotations: true,
            sourcemap,
            absWorkingDir: root,
            tsconfigRaw: '{}',
            logLevel: 'silent',
            plugins: [onlyThese(files, `import { ${name} } from ${JSON.stringify(file)};\nglobalThis.${as} = ${name};\n`)],
        });
    } catch (e) {
        if (!e?.errors) throw e;
        refuse(e.errors.map((x) => x.text));
    }
    // The bundler warns of what it reads otherwise than it is written.
    if (r.warnings.length) refuse(r.warnings.map((w) => `${w.location?.file ?? file}: ${w.text}`));
    const { text } = r.outputFiles[0];
    const problems = scriptProblems(text, as);
    if (problems.length) refuse(problems.map((p) => `${file}: the script built of it ${p}`));
    return { text, files: Object.keys(r.metafile.inputs).map((f) => f.replace(`${PLACE}:`, '')).filter((f) => f !== START) };
}

// ── the finished script, read once more ─────────────────────────────────

const K = ts.SyntaxKind;
const MAP_COMMENT = /\n\/\/# sourceMappingURL=data:application\/json;base64,[A-Za-z0-9+/=]*\s*$/;

let members = null;
/** May a script of modules use a member of this name, on whatever object? By name only: there are no types any more. */
function memberKnown(name) {
    if (!members) {
        members = new Set([...LANGUAGE.values(), ...SDK_LANGUAGE.values()].flatMap((names) => [...names]));
        const sdk = ts.createSourceFile('index.ts', fs.readFileSync(path.join(root, 'sdk/index.ts'), 'utf8'), ts.ScriptTarget.ES2022, true);
        for (const s of sdk.statements.filter(ts.isInterfaceDeclaration)) for (const m of s.members) if (m.name) members.add(m.name.getText(sdk));
    }
    return members.has(name) || ownName(name);
}

/** The checker of one JavaScript text, which knows no name but those the text declares. */
function scopesOf(text) {
    const sf = ts.createSourceFile('/module.js', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const host = {
        getSourceFile: (f) => (f === '/module.js' ? sf : undefined), getDefaultLibFileName: () => '/lib.d.ts', writeFile() {}, getCurrentDirectory: () => '/', getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true, getNewLine: () => '\n', fileExists: (f) => f === '/module.js', readFile: () => undefined,
    };
    const program = ts.createProgram({ rootNames: ['/module.js'], options: { allowJs: true, noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.ES2022 }, host });
    return { sf, checker: program.getTypeChecker(), broken: program.getSyntacticDiagnostics(sf) };
}

/** Is it what an assignment or a `for` writes to, itself or inside a pattern: (a.b) += 1, ({ cookie: c } = x), for ([a.b] of x)? */
function writtenTo(node) {
    let n = node;
    while (ts.isObjectLiteralExpression(n.parent) || ts.isArrayLiteralExpression(n.parent) || ts.isPropertyAssignment(n.parent) || ts.isSpreadAssignment(n.parent) || ts.isSpreadElement(n.parent) || ts.isParenthesizedExpression(n.parent)) n = n.parent;
    if (ts.isForOfStatement(n.parent) || ts.isForInStatement(n.parent)) return n.parent.initializer === n;
    if (!ts.isBinaryExpression(n.parent) || n.parent.left !== n) return false;
    const { kind } = n.parent.operatorToken;
    return kind >= K.FirstAssignment && kind <= K.LastAssignment;
}

/**
 * What the finished script holds that no module may: a comment only the
 * browser sees, a name of the page or the browser, a member the lint refuses
 * under every type, a write to an object. `as`: the one name it sets.
 */
export function scriptProblems(text, as) {
    const code = text.replace(MAP_COMMENT, '\n');
    // In a script (not in a module) the browser takes these for the start of a comment, as no parser of modules does.
    const html = /<!--|-->/.exec(code);
    if (html) return [`holds ${html[0]}, which the browser reads as a comment`];
    const { sf, checker, broken } = scopesOf(code);
    if (broken.length) return [`cannot be parsed: ${ts.flattenDiagnosticMessageText(broken[0].messageText, ' ')}`];
    const out = new Set();
    const member = (name) => {
        if (name === null) out.add('names a member that cannot be read here (a[x])');
        else if (!memberKnown(name)) out.add(`uses .${name}`);
    };
    const keyOf = (n) => (ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) ? n.text : ts.isComputedPropertyName(n) && ts.isStringLiteralLike(n.expression) ? n.expression.text : null);
    const isNumber = (n) => ts.isNumericLiteral(n);
    // The last statement of the script: globalThis.<as> = <the module>;
    const only = sf.statements.length === 2 && ts.isExpressionStatement(sf.statements[1]) && ts.isCallExpression(sf.statements[1].expression) ? sf.statements[1].expression.expression : null;
    const body = only && ts.isParenthesizedExpression(only) && ts.isArrowFunction(only.expression) && ts.isBlock(only.expression.body) ? only.expression.body.statements : [];
    const gives = body.at(-1);
    if (!gives || !ts.isExpressionStatement(gives) || !new RegExp(`^globalThis\\.${as} = [A-Za-z_$][\\w$]*;$`).test(gives.getText(sf))) return ['is not one function that ends by giving the module'];

    const visit = (node) => {
        if (node === gives) return;
        if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && writtenTo(node)) out.add(`writes to ${node.getText(sf).slice(0, 60)}`);
        if (ts.isPropertyAccessExpression(node)) member(node.name.text);
        else if (ts.isElementAccessExpression(node)) {
            if (!isNumber(node.argumentExpression)) member(ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null);
        } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && !node.dotDotDotToken) member(keyOf(node.propertyName ?? node.name));
        else if (ts.isObjectLiteralElementLike(node) && node.name) {
            if (writtenTo(node.parent)) member(keyOf(node.name));
            else if (keyOf(node.name) === null || fieldMessage(keyOf(node.name))) out.add(`has a field ${node.name.getText(sf).slice(0, 60)}`);
        }
        else if (ts.isDeleteExpression(node)) out.add('deletes a member');
        else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === K.PlusPlusToken || node.operator === K.MinusMinusToken) && !ts.isIdentifier(node.operand)) out.add(`writes to ${node.operand.getText(sf).slice(0, 60)}`);
        else if (node.kind === K.ImportKeyword || node.kind === K.ThisKeyword || node.kind === K.SuperKeyword || ts.isMetaProperty(node) || ts.isClassLike(node) || ts.isWithStatement(node)) out.add(`holds ${node.getText(sf).slice(0, 30)}`);
        if (ts.isIdentifier(node) && isUse(node)) {
            const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            if (!symbol?.declarations?.length && !GLOBALS.has(node.text) && !SDK_GLOBALS.has(node.text)) out.add(`uses ${node.text}, which it does not declare`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return [...out];
}

/** Is this name a use of a variable, and not the name of a member, a field or a label? */
function isUse(id) {
    const p = id.parent;
    if (ts.isPropertyAccessExpression(p)) return p.name !== id;
    if (ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) return p.name !== id;
    if (ts.isBindingElement(p)) return p.propertyName !== id;
    return !(ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p));
}
