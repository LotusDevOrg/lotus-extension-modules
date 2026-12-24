// SPDX-License-Identifier: MIT
// Source rules of this repository (npm run lint), on the syntax tree of
// each file (the TypeScript compiler's parser). A file it cannot parse fails.
//
//   everywhere:   no import of the Lotus wallet core (@wallet/…, @shared/…):
//                 it is not part of this repository and modules never need it;
//                 every import(), require() and import type names a string literal;
//   what is bundled (all but scripts/ and test/): no source map comment,
//                 which names files for a bundler to read;
//   sdk/:         imports only its own files;
//   src/modules/: imports only its own files and 'lotus-site-sdk'; no dynamic
//                 import() or require(); none of the APIs a module must not use
//                 (network, storage, cookies, extension APIs, timers, events,
//                 page changes, navigation, code loading, logging, clocks and
//                 randomness), by name, by property (a.b or a['b']), and no
//                 call through a computed property (a[x]()).
//                 No character that a reviewer cannot see.
//                 test/harness.test.ts and the contract test check the same at
//                 run time; this lint says it at the line that does it.
//
// This catches honest mistakes early. It is not a sandbox: JavaScript can
// reach an API in ways no static check sees. What keeps a module from doing
// harm is in SECURITY.md (review, the pinned commit, the extension's checks).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { plainLine } from '../harness/patterns.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['sdk', 'src', 'harness', 'playground', 'dev-extension', 'test', 'scripts'];
/** What a build of this repository bundles. */
const BUNDLED = /^(sdk|src|harness|playground|dev-extension)\//;
const EXT = /\.(ts|mts|cts|js|mjs|cjs)$/;

/** Names a module must not refer to (globals), with what they are. */
const GLOBALS = new Map(
    Object.entries({
        'network or messaging': ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'BroadcastChannel', 'SharedWorker', 'Worker', 'postMessage', 'importScripts'],
        storage: ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore'],
        "extension APIs (the background is the extension's)": ['chrome', 'browser'],
        'code loading': ['eval', 'Function', 'require', 'Reflect', 'Proxy', 'WebAssembly'],
        'timers (scan is synchronous; the runtime schedules)': ['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask'],
        'events and observers (the runtime watches the page)': ['MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'addEventListener', 'removeEventListener'],
        'the global page objects (use the root and url scan is given)': ['document', 'window', 'globalThis', 'self', 'top', 'parent', 'opener', 'frames'],
        navigation: ['location', 'history', 'alert', 'confirm', 'prompt'],
        'device and browser details': ['navigator', 'screen'],
        logging: ['console'],
        'clocks and randomness (ids come from addresses)': ['Date', 'performance', 'crypto'],
    }).flatMap(([what, names]) => names.map((n) => [n, what])),
);

/** Members a module must not use (a.b, a['b']), with what they are. */
const MEMBERS = new Map(
    Object.entries({
        cookies: ['cookie'],
        'acting on the page': ['click', 'focus', 'blur', 'submit', 'requestSubmit', 'dispatchEvent', 'scrollIntoView', 'scrollTo', 'scrollBy', 'showModal', 'showPopover'],
        'changing the page (the runtime places the button)': [
            'append', 'prepend', 'appendChild', 'insertBefore', 'replaceChild', 'replaceWith', 'replaceChildren', 'removeChild', 'remove', 'before', 'after',
            'insertAdjacentHTML', 'insertAdjacentElement', 'insertAdjacentText', 'setAttribute', 'setAttributeNS', 'setAttributeNode', 'removeAttribute',
            'removeAttributeNS', 'removeAttributeNode', 'toggleAttribute', 'attachShadow', 'normalize', 'setHTMLUnsafe', 'style', 'classList', 'dataset', 'write', 'writeln',
            'execCommand',
        ],
        'events (the runtime watches the page)': ['addEventListener', 'removeEventListener'],
        'network or messaging': ['sendBeacon', 'postMessage', 'fetch', 'XMLHttpRequest', 'WebSocket'],
        storage: ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore'],
        'the global page objects (use the root and url scan is given)': ['defaultView', 'contentWindow', 'contentDocument', 'parentWindow', 'opener', 'frames', 'top', 'parent'],
        'code loading': ['constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__'],
        'clocks and randomness (ids come from addresses)': ['random', 'now', 'getRandomValues', 'randomUUID'],
        navigation: ['location', 'history', 'reload', 'pushState', 'replaceState'],
        'device and browser details': ['navigator'],
    }).flatMap(([what, names]) => names.map((n) => [n, what])),
);

/** Properties a module must not assign (el.x = …). */
const WRITTEN = new Set(['innerHTML', 'outerHTML', 'textContent', 'innerText', 'outerText', 'nodeValue', 'className', 'id', 'href', 'src', 'srcset', 'value', 'hidden', 'title', 'name']);

const ASSIGN = new Set([
    ts.SyntaxKind.EqualsToken, ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.BarBarEqualsToken,
    ts.SyntaxKind.AmpersandAmpersandEqualsToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

function scriptKind(file) {
    if (/\.(ts|mts|cts)$/.test(file)) return ts.ScriptKind.TS;
    return ts.ScriptKind.JS;
}

/** The syntax errors of a parsed file (a one-file program that resolves and checks nothing else). */
function syntaxErrors(rel, sf) {
    const host = {
        getSourceFile: (name) => (name === rel ? sf : undefined),
        getDefaultLibFileName: () => 'lib.d.ts',
        writeFile: () => {},
        getCurrentDirectory: () => '/',
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        fileExists: (f) => f === rel,
        readFile: () => undefined,
    };
    const program = ts.createProgram({ rootNames: [rel], options: { noResolve: true, noLib: true, allowJs: true, noEmit: true }, host });
    return program.getSyntacticDiagnostics(program.getSourceFile(rel));
}

/** Is this identifier a name being declared or a member name, rather than a reference to a global? */
function notAReference(id) {
    const p = id.parent;
    if (!p) return false;
    if ((ts.isPropertyAccessExpression(p) || ts.isPropertyAccessChain?.(p)) && p.name === id) return true;
    if (ts.isQualifiedName(p) && p.right === id) return true;
    if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isMethodSignature(p) ||
        ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p) || ts.isEnumMember(p)) && p.name === id) return true;
    if (ts.isShorthandPropertyAssignment(p)) return false; // { fetch }: a reference
    if (ts.isBindingElement(p) && p.propertyName === id) return true; // { fetch: f } = o
    if ((ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) && p.propertyName === id) return true;
    if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
    if (ts.isJsxAttribute?.(p)) return true;
    return false;
}

/** The expression inside parentheses, `as`, `satisfies`, `<T>` and `!`. */
function unwrap(node) {
    let n = node;
    while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n) || ts.isSatisfiesExpression(n))) n = n.expression;
    return n;
}

/** The literal text of a string literal (or a template without substitutions), unwrapped, else null. */
function literal(node) {
    const n = unwrap(node);
    if (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))) return n.text;
    return null;
}

/** A literal index (string or number), unwrapped. */
function literalIndex(node) {
    const n = unwrap(node);
    return !!n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n));
}

/** The key a property name stands for: its text, the literal of a computed name, or null for a computed name that is not a literal. */
function keyOfName(name) {
    if (!name) return null;
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
    if (ts.isComputedPropertyName(name)) {
        const e = unwrap(name.expression);
        return e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isNumericLiteral(e)) ? e.text : null;
    }
    return null;
}

/** Is this object literal the target of a destructuring assignment (({a} = o), for ({a} of …), nested in one)? */
function isAssignmentTarget(obj) {
    let n = obj;
    for (;;) {
        const p = n.parent;
        if (!p) return false;
        if (ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) return true;
        if ((ts.isForOfStatement(p) || ts.isForInStatement(p)) && p.initializer === n) return true;
        if (ts.isParenthesizedExpression(p) || ts.isArrayLiteralExpression(p) || ts.isSpreadElement(p) || ts.isSpreadAssignment(p)) n = p;
        else if ((ts.isPropertyAssignment(p) && p.initializer === n) || ts.isShorthandPropertyAssignment(p)) n = p.parent;
        else if (ts.isBinaryExpression(p) && p.left === n) n = p; // a default value: [a = 1] = …
        else return false;
    }
}

/** Problems of one file: [{line, message}]. `rel` is its path from the repository root, with "/". */
export function lintSource(rel, text) {
    return problemsOf(rel, text).map((p) => ({ ...p, message: plainLine(p.message) }));
}

function problemsOf(rel, text) {
    const out = [];
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, scriptKind(rel));
    const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const add = (node, message) => out.push({ line: at(node), message });

    // A file the parser cannot read is not checked: it fails.
    for (const d of syntaxErrors(rel, sf)) {
        out.push({ line: sf.getLineAndCharacterOfPosition(d.start ?? 0).line + 1, message: `cannot parse: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}` });
    }
    if (out.length) return out;

    const isModule = rel.startsWith('src/modules/');
    const isSdk = rel.startsWith('sdk/');

    // On the text itself, comments included.
    text.replace(/^\uFEFF/, '').split('\n').forEach((s, i) => {
        if (BUNDLED.test(rel) && /source(Mapping)?URL/i.test(s)) out.push({ line: i + 1, message: 'a source map comment (sourceMappingURL): it names files for the bundler to read, and has no place in a source file' });
        const unseen = isModule && /(?![\t\r])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.exec(s);
        if (unseen) out.push({ line: i + 1, message: `a character that is not seen (${plainLine(unseen[0]).slice(1, -1)}): write it as an escape in a string, or leave it out` });
    });

    const checkSpec = (node, spec) => {
        if (/^@(wallet|shared)(\/|$)/.test(spec)) add(node, `imports ${spec}: the Lotus wallet core is not part of this repository (modules use 'lotus-site-sdk' only)`);
        const target = spec.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)) : null;
        if (isSdk && !(target && target.startsWith('sdk/'))) add(node, `imports ${spec}: the SDK imports only its own files`);
        if (isModule && spec !== 'lotus-site-sdk' && !(spec.startsWith('./') && target && target.startsWith('src/modules/'))) {
            add(node, `imports ${spec}: a module imports only 'lotus-site-sdk' and files of src/modules`);
        }
    };

    const visit = (node) => {
        // Static imports and re-exports.
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
            const spec = literal(node.moduleSpecifier);
            if (spec === null) add(node, 'an import whose module is not a string literal');
            else checkSpec(node, spec);
        }
        if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
            const spec = literal(node.moduleReference.expression);
            if (spec === null) add(node, 'import = require() of something not a string literal');
            else checkSpec(node, spec);
            if (isModule) add(node, 'require(): code loading is not for a site module');
        }
        if (ts.isImportTypeNode(node)) {
            const arg = node.argument && ts.isLiteralTypeNode(node.argument) ? literal(node.argument.literal) : null;
            if (arg === null) add(node, 'import type of something not a string literal');
            else checkSpec(node, arg);
        }
        // Dynamic import() and require().
        if (ts.isCallExpression(node)) {
            const callee = node.expression;
            const dynamic = callee.kind === ts.SyntaxKind.ImportKeyword;
            const req = ts.isIdentifier(callee) && callee.text === 'require';
            if (dynamic || req) {
                const spec = literal(node.arguments[0]);
                if (spec === null) add(node, `${dynamic ? 'import()' : 'require()'} of something not a string literal`);
                else checkSpec(node, spec);
                if (isModule) add(node, `${dynamic ? 'import()' : 'require()'}: code loading is not for a site module`);
            }
        }
        if (isModule) {
            if (ts.isIdentifier(node) && GLOBALS.has(node.text) && !notAReference(node)) {
                add(node, `${node.text}: ${GLOBALS.get(node.text)} is not for a site module`);
            }
            const member = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isElementAccessExpression(node) ? literal(node.argumentExpression) : null;
            if (member !== null && MEMBERS.has(member)) add(node, `.${member}: ${MEMBERS.get(member)} is not for a site module`);
            // a[x] with x not a literal (read, write or call) can be any member: not in a module.
            if (ts.isElementAccessExpression(node) && !literalIndex(node.argumentExpression)) add(node, 'a[x] with x not a literal (a computed member) is not for a site module');
            // Destructuring reads members too: const {cookie} = doc, ({click: c} = el), f({append}).
            const keys = [];
            if (ts.isObjectBindingPattern(node)) for (const el of node.elements) keys.push([el, el.propertyName ? keyOfName(el.propertyName) : keyOfName(el.name)]);
            if (ts.isObjectLiteralExpression(node) && isAssignmentTarget(node)) {
                for (const pr of node.properties) {
                    if (ts.isSpreadAssignment(pr)) continue;
                    keys.push([pr, keyOfName(pr.name)]);
                }
            }
            for (const [el, key] of keys) {
                if (key === null) add(el, 'a destructuring key that is not a literal is not for a site module');
                else if (MEMBERS.has(key)) add(el, `{ ${key} }: ${MEMBERS.get(key)} is not for a site module`);
            }
            if (ts.isBinaryExpression(node) && ASSIGN.has(node.operatorToken.kind)) {
                const l = node.left;
                const name = ts.isPropertyAccessExpression(l) ? l.name.text : ts.isElementAccessExpression(l) ? literal(l.argumentExpression) : null;
                if (name !== null && (WRITTEN.has(name) || /^on[a-z]+$/.test(name))) add(node, `.${name} = …: changing the page is not for a site module`);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

function walk(dir) {
    if (!fs.existsSync(dir)) return [];
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(p));
        else if (EXT.test(e.name)) out.push(p);
    }
    return out;
}

export function lintTree(dir = root) {
    const problems = [];
    for (const d of DIRS) {
        for (const f of walk(path.join(dir, d))) {
            const rel = path.relative(dir, f).split(path.sep).join('/');
            for (const p of lintSource(rel, fs.readFileSync(f, 'utf8'))) problems.push(`${rel}:${p.line}: ${p.message}`);
        }
    }
    return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const problems = lintTree();
    for (const p of problems) console.error(p);
    if (problems.length) {
        console.error(`lint: ${problems.length} problem(s)`);
        process.exit(1);
    }
    console.log('lint: ok');
}
