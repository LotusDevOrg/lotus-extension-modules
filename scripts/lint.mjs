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
//   src/modules/: imports only its own files and 'lotus-site-sdk';
//                 It is written in a few SHAPES (scripts/shapes.mjs), and
//                 everything that has none of them is refused;
//   both:         an ALLOW-LIST (scripts/allowed.mjs): the only global names
//                 the code may use, and the only members, object by object.
//                 The files are type-checked first, so `add` on a Set is told
//                 from `add` on the classes of an element, and what would
//                 hide a type (any, as, x is T, overloads) is refused in a
//                 module. Selectors and attribute names are read too: they
//                 are texts the lint can see. Everything else is refused,
//                 with what to do instead. Plain TypeScript files only, and
//                 no text that two programs read in two ways (textProblems).
//
// npm run lint -- --release: the same, and it names the modules that stay
// out of the extension because their network has no number yet.
//
// This is a filter, not a sandbox: it catches mistakes early and leaves a
// reviewer little to look for. A person reads every module and decides
// (SECURITY.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
    COPY_MESSAGE, GLOBALS, JSON_MESSAGE, LANGUAGE, SDK_GLOBALS, SDK_LANGUAGE, SELECTOR_MESSAGE, WRITE_MESSAGE, attributeAllowed, attributeMessage, fieldMessage, globalMessage, memberMessage, ownName, pageMessage,
    selectorMessage, selectorProblem,
} from './allowed.mjs';
import { listedModules } from './listed.mjs';
import { optionsFor } from './options.mjs';
import { fileShape, isSiteModule, keyOfName, kindProblem, literal, numbered, unwrap, versionOne } from './shapes.mjs';
import { plainLine } from '../harness/plain.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['sdk', 'src', 'harness', 'playground', 'dev-extension', 'test', 'scripts'];
/** What a build of this repository bundles beside src/ and sdk/, where allowList says it. */
const BUNDLED = /^(harness|playground|dev-extension)\//;
const EXT = /\.(ts|mts|cts|js|mjs|cjs)$/;

function scriptKind(file) {
    if (/\.(ts|mts|cts)$/.test(file)) return ts.ScriptKind.TS;
    return ts.ScriptKind.JS;
}

const parsed = new Map(); // the files on disk, parsed once
let last; // the last program: the next one reuses what did not change

/** The program of some files (absolute path -> parsed file) of the repository `dir`: they are type-checked, with the browser's and the language's types and the SDK. */
function programOf(files, dir) {
    const options = optionsFor(dir, [path.join(dir, 'sdk/index.ts'), path.join(root, 'sdk/index.ts')]);
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile.bind(host);
    host.getSourceFile = (name, ...rest) => {
        if (files.has(name)) return files.get(name);
        if (!name.includes('/node_modules/typescript/lib/')) return read(name, ...rest);
        if (!parsed.has(name)) parsed.set(name, read(name, ...rest));
        return parsed.get(name);
    };
    const exists = host.fileExists.bind(host);
    host.fileExists = (name) => files.has(name) || exists(name);
    host.getCurrentDirectory = () => dir;
    last = ts.createProgram({ rootNames: [...files.keys()], options, host, oldProgram: last });
    return last;
}

/** Is this identifier a name being declared or a member name, rather than a reference to a variable? */
function notAReference(id) {
    const p = id.parent;
    if (!p) return false;
    if ((ts.isPropertyAccessExpression(p) || ts.isPropertyAccessChain?.(p)) && p.name === id) return true;
    if (ts.isQualifiedName(p) && p.right === id) return true;
    if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isMethodSignature(p) ||
        ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p) || ts.isEnumMember(p)) && p.name === id) return true;
    if (ts.isShorthandPropertyAssignment(p)) return false; // { fetch }: a reference
    if (ts.isBindingElement(p) && p.propertyName === id) return true; // { fetch: f } = o
    if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
    if (ts.isJsxAttribute?.(p)) return true;
    if (ts.isImportClause(p) || ts.isNamespaceImport(p) || ts.isImportSpecifier(p) || ts.isNamespaceExport(p) || ts.isMetaProperty(p)) return true;
    // export { fetch }, export { fetch as a }: a reference; export { a } from './b': none.
    if (ts.isExportSpecifier(p)) return !!p.parent.parent.moduleSpecifier || (p.propertyName ?? p.name) !== id;
    if ((ts.isVariableDeclaration(p) || ts.isBindingElement(p) || ts.isParameter(p) || ts.isFunctionLike(p) || ts.isClassLike(p) || ts.isEnumDeclaration(p) || ts.isModuleDeclaration(p)) && p.name === id) return true;
    return false;
}

/** Is a type only: gone from the code that runs. */
function typeOnly(node) {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isTypeParameterDeclaration(node)) return true;
    // `class A extends B {}` and `open<string>` are values with type arguments, though the parser calls them types.
    if (ts.isExpressionWithTypeArguments(node)) return ts.isHeritageClause(node.parent) && node.parent.token === ts.SyntaxKind.ImplementsKeyword;
    return ts.isTypeNode(node);
}

/** Is the name declared in this file as something that exists when the code runs (a variable, a function, an import), where the reference is? */
function declaredHere(checker, id) {
    const p = id.parent;
    let sym;
    if (ts.isShorthandPropertyAssignment(p) && p.name === id) sym = checker.getShorthandAssignmentValueSymbol(p);
    else if (ts.isExportSpecifier(p)) sym = checker.getExportSpecifierLocalTargetSymbol(p);
    else sym = checker.getSymbolAtLocation(id);
    // An imported type is not there when the code runs.
    if (sym && sym.flags & ts.SymbolFlags.Alias) {
        const real = checker.getAliasedSymbol(sym);
        if (real.declarations && !(real.flags & ts.SymbolFlags.Value)) return false;
    }
    return (sym?.declarations ?? []).some((d) => {
        if (d.getSourceFile() !== id.getSourceFile()) return false;
        if (ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Ambient) return false; // declare const process: …
        for (let n = d; n; n = n.parent) if (ts.isModuleDeclaration(n) && (n.flags & ts.NodeFlags.GlobalAugmentation)) return false; // declare global { … }
        if (ts.isImportSpecifier(d)) return !d.isTypeOnly && !d.parent.parent.isTypeOnly;
        if (ts.isImportClause(d)) return !d.isTypeOnly;
        if (ts.isNamespaceImport(d)) return !d.parent.isTypeOnly;
        return ts.isVariableDeclaration(d) || ts.isBindingElement(d) || ts.isParameter(d) || ts.isFunctionDeclaration(d) || ts.isFunctionExpression(d) || ts.isClassLike(d) || ts.isEnumDeclaration(d) || ts.isEnumMember(d) || ts.isModuleDeclaration(d);
    });
}

/** Is this expression written to: a.b = …, a.b++, delete a.b, ({ x: a.b } = …), [a.b] = …, for (a.b of …)? */
function isWritten(node) {
    let n = node;
    for (;;) {
        const p = n.parent;
        if (!p) return false;
        if (ts.isBinaryExpression(p)) {
            if (p.left !== n) return false;
            const op = p.operatorToken.kind;
            return op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment;
        }
        if (ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) return p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken;
        if (ts.isDeleteExpression(p)) return true;
        if (ts.isForOfStatement(p) || ts.isForInStatement(p)) return p.initializer === n;
        if (ts.isPropertyAssignment(p) && p.initializer === n) return isAssignmentTarget(p.parent);
        if (ts.isArrayLiteralExpression(p) || ts.isSpreadElement(p) || ts.isSpreadAssignment(p) || ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p) ||
            ts.isTypeAssertionExpression(p) || ts.isSatisfiesExpression(p) || (ts.isObjectLiteralExpression(p) && ts.isSpreadAssignment(n))) n = p;
        else return false;
    }
}

/** A literal index (string or number), unwrapped. */
function literalIndex(node) {
    const n = unwrap(node);
    return !!n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n));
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

/** The `const` a name stands for, through imports, or null. */
function constantOf(checker, id) {
    let sym = checker.getSymbolAtLocation(id);
    if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
    const d = sym?.valueDeclaration;
    return d && ts.isVariableDeclaration(d) && ts.isIdentifier(d.name) && ts.isVariableDeclarationList(d.parent) && d.parent.flags & ts.NodeFlags.Const ? d : null;
}

/** The expression inside parentheses and `as const`: those change nothing when the code runs. Any other `as` stays, and `satisfies`. */
function bare(node) {
    let n = node;
    while (n && (ts.isParenthesizedExpression(n) || (ts.isAsExpression(n) && ts.isConstTypeReference(n.type)))) n = n.expression;
    return n;
}

/** The object or the list written in the code that an expression is, from a constant made with `as const` and without a type, or null. */
function writtenOut(checker, node, depth = 0) {
    if (!node || depth > 8) return null;
    const n = bare(node);
    if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n)) return n;
    if (ts.isPropertyAccessExpression(n)) return writtenOut(checker, fieldOf(checker, n, depth), depth + 1);
    if (!ts.isIdentifier(n)) return null;
    const d = constantOf(checker, n);
    const v = d?.initializer;
    return v && !d.type && ts.isAsExpression(v) && ts.isConstTypeReference(v.type) ? writtenOut(checker, v, depth + 1) : null;
}

/** What is written for a.b, a being an object written out: one field of that name, nothing taken from elsewhere. Else null. */
function fieldOf(checker, access, depth) {
    const obj = writtenOut(checker, access.expression, depth + 1);
    if (!obj || !ts.isObjectLiteralExpression(obj)) return null;
    if (!obj.properties.every((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && keyOfName(p.name) !== null)) return null;
    const named = obj.properties.filter((p) => keyOfName(p.name) === access.name.text);
    return named.length === 1 && ts.isPropertyAssignment(named[0]) ? named[0].initializer : null;
}

/** Every text an expression can be, read where the texts are written ('a', a constant, a field of an `as const` object, an item of an `as const` list in a for … of), never from its type; else null. */
function textsOf(checker, node, depth = 0) {
    if (!node || depth > 8) return null;
    const n = bare(node);
    const all = (nodes) => {
        const out = nodes.map((x) => textsOf(checker, x, depth + 1));
        return out.length && out.every(Boolean) ? out.flat() : null;
    };
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
    if (ts.isConditionalExpression(n)) return all([n.whenTrue, n.whenFalse]);
    if (ts.isPropertyAccessExpression(n)) return textsOf(checker, fieldOf(checker, n, depth), depth + 1);
    if (!ts.isIdentifier(n)) return null;
    const d = constantOf(checker, n);
    if (!d) return null;
    if (d.initializer) return textsOf(checker, d.initializer, depth + 1);
    const loop = d.parent.parent;
    const list = ts.isForOfStatement(loop) && loop.initializer === d.parent ? writtenOut(checker, loop.expression, depth + 1) : null;
    return list && ts.isArrayLiteralExpression(list) ? all([...list.elements]) : null;
}

/** The names that change the list, the Set or the Map they are called on. */
const CHANGES_IT = new Set([['Array', 'ReadonlyArray'], ['Set', 'ReadonlySet'], ['Map', 'ReadonlyMap']].flatMap(([all, reading]) => [...LANGUAGE.get(all)].filter((n) => !LANGUAGE.get(reading).has(n))));

/**
 * Is this something the function that is running made itself: a list written
 * here ([…]), or a const of the function whose value is written […], new Set(…)
 * or new Map(…)? Told by how it is written: a type can say that a list of the
 * file is one that may change.
 */
function madeHere(checker, node) {
    let n = node;
    while (ts.isParenthesizedExpression(n)) n = n.expression;
    if (ts.isArrayLiteralExpression(n)) return true;
    const d = ts.isIdentifier(n) ? constantOf(checker, n) : null;
    let outer = d?.parent;
    while (outer && !ts.isFunctionLike(outer)) outer = outer.parent;
    const v = outer && d.initializer;
    if (!v) return false;
    return ts.isArrayLiteralExpression(v) || (ts.isNewExpression(v) && ts.isIdentifier(v.expression) && ['Set', 'Map'].includes(v.expression.text) && !declaredHere(checker, v.expression));
}

const isAny = (type) => !!(type.flags & ts.TypeFlags.Any);

/** any, or a list, a Map… of any. */
function holdsAny(checker, type, depth = 0) {
    if (isAny(type)) return true;
    if (depth > 3) return false;
    if (type.isUnionOrIntersection()) return type.types.some((t) => holdsAny(checker, t, depth + 1));
    if (type.flags & ts.TypeFlags.Object && type.objectFlags & ts.ObjectFlags.Reference) return checker.getTypeArguments(type).some((t) => holdsAny(checker, t, depth + 1));
    return false;
}

const SELECTORS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches']);
const ANY = 'the type of this is not known (any), so the lint cannot tell what the code does with it. Give your lists and Maps the type of what they hold, and call Object.values and Object.entries on objects of your own only.';
const NOT_MINE = (name) => `.${name}(…) changes a list, a Set or a Map: only one that the function made itself, as a const whose value is written […], new Set(…) or new Map(…). Make a copy first: const mine = [...list], or [...list].sort().`;
const CAST = "as …: a module does not tell the type check what something is; it asks (if (link) …, find((a) => …)). Only 'as const' is for a module.";

/** Which rule a declaration of a member is under: the page's or the language's own objects ({ type }), the SDK, or the module's own. */
function ownerOf(declaration, sdkDirs) {
    const file = declaration.getSourceFile().fileName;
    if (sdkDirs.some((d) => file.startsWith(d))) return { sdk: true };
    if (!file.includes('/node_modules/')) return { own: true };
    const p = declaration.parent;
    let type = '?';
    if (p && ts.isInterfaceDeclaration(p)) type = p.name.text;
    else if (p && ts.isTypeLiteralNode(p) && ts.isVariableDeclaration(p.parent)) type = `typeof ${p.parent.name.getText()}`;
    return { type, page: /\/lib\.dom\./.test(file) && !LANGUAGE.has(type) };
}

/** The allow-list (scripts/allowed.mjs) on a file of src/ or sdk/: everything it uses that is not in it. */
function allowList(sf, checker, { isSdk, sdkDirs }, add, addAt) {
    const globals = (name) => GLOBALS.has(name) || (isSdk && SDK_GLOBALS.has(name));
    const language = (type, name) => !!(LANGUAGE.get(type)?.has(name) || (isSdk && SDK_LANGUAGE.get(type)?.has(name)));
    const unknown = []; // of type any: said at the end, where nothing else is

    /** Why the member `name` of something of this type is refused, or null. */
    const refusal = (type, name) => {
        const parts = (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Never)));
        if (!parts.length) return `.${name}: the type says there is nothing here to read.`;
        for (const t of parts) {
            if (isAny(t)) return ownName(name) ? ANY : memberMessage(name);
            const of = checker.getApparentType(t);
            if (checker.isTupleType(of) && (name === 'length' || /^\d+$/.test(name))) continue;
            // a[0]: a list or a text.
            if (/^\d+$/.test(name)) {
                const why = refusal(t, 'length');
                if (why) return memberMessage(name, checker.typeToString(t));
                continue;
            }
            const found = checker.getPropertyOfType(of, name);
            const declarations = found?.declarations ?? [];
            if (!declarations.length) {
                if (!ownName(name)) return memberMessage(name);
                if (!found && !checker.getIndexTypeOfType(of, ts.IndexKind.String)) return `.${name}: nothing says that this has a field of that name. Write its type.`;
                continue;
            }
            for (const d of declarations) {
                const owner = ownerOf(d, sdkDirs);
                if (owner.sdk) continue;
                if (owner.own) {
                    if (!ownName(name)) return memberMessage(name);
                } else if (owner.page) return pageMessage(name, owner.type);
                else if (!language(owner.type, name)) return memberMessage(name, owner.type);
            }
        }
        return null;
    };

    /** A method that is given a selector or an attribute's name: called where it is named, with a text the lint can read. */
    const reading = (node, name) => {
        let n = node;
        while (ts.isParenthesizedExpression(n.parent) || ts.isNonNullExpression(n.parent)) n = n.parent;
        const call = ts.isCallExpression(n.parent) && n.parent.expression === n ? n.parent : null;
        const texts = call ? textsOf(checker, call.arguments[0]) : null;
        if (SELECTORS.has(name)) {
            if (!texts) add(node, SELECTOR_MESSAGE(name));
            for (const t of texts ?? []) selector(node, t);
        } else if (isSdk && call) return; // sdk/attributes.ts takes the name from the module, where it is read
        else if (!texts) add(node, `${name}: call it on the element, with the attribute's name between quotes: link.${name}('href').`);
        else {
            for (const t of texts) if (!attributeAllowed(t)) add(node, attributeMessage(name, t));
        }
    };
    const selector = (node, text) => {
        const bad = selectorProblem(text);
        if (bad) add(node, selectorMessage(text, bad));
    };
    /** Is it the page's view, or an element's (Page, PageElement of the SDK)? */
    const isView = (type) => (type.isUnionOrIntersection() ? type.types : [type]).some((t) => (t.symbol?.declarations ?? []).some((d) => ts.isInterfaceDeclaration(d) && /^Page(Element)?$/.test(d.name.text) && ownerOf(d.members[0] ?? d, sdkDirs).sdk));
    /** Is this name a function of the SDK, wherever it is imported from? */
    const isSdkFunction = (id) => {
        let sym = ts.isShorthandPropertyAssignment(id.parent) ? checker.getShorthandAssignmentValueSymbol(id.parent) : checker.getSymbolAtLocation(id);
        if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
        const d = sym?.valueDeclaration;
        return !!d && ts.isFunctionDeclaration(d) && sdkDirs.some((dir) => d.getSourceFile().fileName.startsWith(dir));
    };
    /**
     * jsonAttribute(el, 'data-…'), the one function of the SDK: the same rule as
     * el.getAttribute. The name is written in two places only, the import and the
     * call itself: under any other form nobody can read what it is called with.
     */
    const readsJson = (id) => {
        const p = id.parent;
        const imported = ts.isImportSpecifier(p) && !p.propertyName && p.parent.parent.parent.moduleSpecifier.text === 'lotus-site-sdk';
        if (imported) return;
        const [el, name, ...more] = ts.isCallExpression(p) && p.expression === id ? p.arguments : [];
        const texts = el && name && !more.length && !ts.isSpreadElement(el) ? textsOf(checker, name) : null;
        if (!texts) add(id, JSON_MESSAGE);
        for (const t of texts ?? []) if (!attributeAllowed(t)) add(id, attributeMessage('jsonAttribute', t));
    };
    const readsText = (name) => SELECTORS.has(name) || name === 'getAttribute' || name === 'hasAttribute';

    /** What a shorthand field ({ a }) stands for: the value of the constant of that name, or null. */
    const shorthandOf = (node) => {
        const d = checker.getShorthandAssignmentValueSymbol(node)?.valueDeclaration;
        return d && ts.isVariableDeclaration(d) && ts.isVariableDeclarationList(d.parent) && d.parent.flags & ts.NodeFlags.Const ? (d.initializer ?? null) : null;
    };

    const visit = (node) => {
        // Types are gone when the code runs; `any` and `x is T` make them say what is not so.
        if (!isSdk && node.kind === ts.SyntaxKind.AnyKeyword) add(node, "any: a module keeps the type check whole. Write the type, or 'unknown'.");
        if (!isSdk && ts.isTypePredicateNode(node)) add(node, 'x is T: let TypeScript work the type out; leave out the type of what the function returns.');
        if (typeOnly(node)) return void ts.forEachChild(node, typesOf);
        const form = isSdk ? null : kindProblem(node);
        if (form) add(node, form);
        const modifiers = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : [];
        const has = (kind) => modifiers.some((m) => m.kind === kind);

        // (no value returned: forEachChild stops at the first one that is not undefined)
        if (has(ts.SyntaxKind.DeclareKeyword)) {
            add(node, 'declare: a module works with what scan() is given and what it imports; it has nothing else to declare.');
            return;
        }
        if (ts.isImportEqualsDeclaration(node)) {
            add(node, `import ${node.name.text} = …: write import { … } from './file' instead.`);
            return;
        }
        if (!isSdk) {
            if ((ts.isAsExpression(node) && !ts.isConstTypeReference(node.type)) || ts.isTypeAssertionExpression(node)) add(node, CAST);
            if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.exclamationToken) add(node, `${node.name.getText(sf)}!: give it its value where you declare it.`);
            if (ts.isFunctionLike(node) && 'body' in node && !node.body && !typeOnly(node.parent)) add(node, 'a function declared twice (overloads): write one function, with the type of what it takes.');
        }
        if (ts.isClassLike(node)) add(node, 'class: a module is plain functions and constants.');
        if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) add(node, 'import.meta is not for a site module. Use the page and the url that scan() is given.');
        if (has(ts.SyntaxKind.AsyncKeyword) || ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) {
            add(node, 'async, await: scan() answers at once with what the page holds now; the extension calls it again when the page changes.');
        }
        if (node.kind === ts.SyntaxKind.ThisKeyword || (ts.isParameter(node) && ts.isIdentifier(node.name) && node.name.text === 'this')) {
            add(node, 'this: a module is plain functions. Pass what a function needs as its parameters.');
        }
        if (ts.isAccessor(node)) add(node, `${ts.isGetAccessor(node) ? 'get' : 'set'} ${keyOfName(node.name) ?? '[…]'}: use a plain field. What a module returns must not change between two readings.`);
        if (ts.isWithStatement(node) || ts.isDebuggerStatement(node)) add(node, `${ts.isWithStatement(node) ? 'with' : 'debugger'} is not for a site module.`);

        // Global names: declared in this file, or in the list.
        if (ts.isIdentifier(node) && !notAReference(node) && node.text !== 'this') {
            if (node.text === 'arguments') add(node, 'arguments: name the parameters, or take the rest of them: (...items).');
            else if (!declaredHere(checker, node)) {
                if (!globals(node.text)) add(node, globalMessage(node.text));
                else if (isWritten(node)) add(node, `${node.text} = …: a module never replaces the names every script shares. Declare a variable of your own: const mine = ….`);
            }
        }

        if (!isSdk && ts.isIdentifier(node) && (node.text === 'jsonAttribute' || isSdkFunction(node))) readsJson(node);
        // A copy of a view, or the list of what it has: { ...page }, const { ...all } = el, Object.values(el).
        const copied = ts.isSpreadAssignment(node) ? node.expression : ts.isObjectBindingPattern(node) && node.elements.some((e) => e.dotDotDotToken) ? node : null;
        const listed = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'Object' ? node.arguments : [];
        for (const n of copied ? [copied] : listed) if (!isSdk && isView(checker.getTypeAtLocation(n))) add(node, COPY_MESSAGE);

        // Members: a.b, a['b'].
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
            const name = ts.isPropertyAccessExpression(node) ? node.name.text : literalIndex(node.argumentExpression) ? unwrap(node.argumentExpression).text : null;
            // a[x] with x not a literal (read, written or called) can be any member.
            if (name === null) add(node, 'a[x] with x not a literal (a computed member) is not for a site module: it can be any member. Name the field, use a Map, or a for … of loop.');
            if (isWritten(node)) add(node, WRITE_MESSAGE(name === null || /^\d/.test(name) ? `[${name ?? 'x'}]` : `.${name}`));
            else if (name !== null) {
                const why = refusal(checker.getTypeAtLocation(node.expression), name);
                if (why === ANY) unknown.push(node);
                else if (why) add(node, why);
                else if (readsText(name)) reading(node, name);
                else if (!isSdk && CHANGES_IT.has(name) && !(ts.isCallExpression(node.parent) && node.parent.expression === node && madeHere(checker, node.expression))) add(node, NOT_MINE(name));
            }
        }
        // Destructuring reads members too: const { cookie } = doc, ({ click: c } = el), f({ append }).
        const keys = [];
        if (ts.isObjectBindingPattern(node)) for (const el of node.elements) if (!el.dotDotDotToken) keys.push([el, keyOfName(el.propertyName ?? el.name)]);
        if (ts.isObjectLiteralExpression(node) && isAssignmentTarget(node)) for (const pr of node.properties) if (!ts.isSpreadAssignment(pr)) keys.push([pr, keyOfName(pr.name)]);
        for (const [el, key] of keys) {
            if (key === null) {
                add(el, 'a destructuring key that is not a literal is not for a site module: name the field.');
                continue;
            }
            const why = refusal(checker.getTypeAtLocation(node), key);
            if (why === ANY) unknown.push(el);
            else if (why) add(el, why);
            else if (readsText(key)) add(el, `${key}: call it on the element: link.${key}('…').`);
            else if (!isSdk && CHANGES_IT.has(key)) add(el, NOT_MINE(key));
        }
        if (ts.isObjectLiteralElementLike(node) && node.name && !isAssignmentTarget(node.parent)) {
            const key = keyOfName(node.name);
            const acting = isSdk || key === null ? null : fieldMessage(key);
            if (acting) add(node, acting);
            if (key === null) add(node, '[…]: …: a field whose name is worked out when the code runs is not for a site module: name the field, or use a Map.');
            // The extension asks the page with this selector itself.
            if (key === 'itemSelector') {
                const from = ts.isPropertyAssignment(node) ? node.initializer : ts.isShorthandPropertyAssignment(node) ? shorthandOf(node) : null;
                const texts = textsOf(checker, from);
                if (!texts) add(node, SELECTOR_MESSAGE('itemSelector'));
                for (const t of texts ?? []) selector(node, t);
            }
        }
        // An unknown type, wherever it comes in: it would become any other type without a word.
        if (!isSdk && (ts.isCallExpression(node) || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || (ts.isIdentifier(node) && !notAReference(node)) || ts.isParameter(node))) {
            if (holdsAny(checker, checker.getTypeAtLocation(node))) unknown.push(node);
        }
        ts.forEachChild(node, visit);
    };
    const typesOf = (node) => {
        if (!isSdk && node.kind === ts.SyntaxKind.AnyKeyword) add(node, "any: a module keeps the type check whole. Write the type, or 'unknown'.");
        if (!isSdk && ts.isTypePredicateNode(node)) add(node, 'x is T: let TypeScript work the type out; leave out the type of what the function returns.');
        ts.forEachChild(node, typesOf);
    };
    visit(sf);

    // Comments that change how the file is checked, or what is built of it.
    const off = /@ts-(?:nocheck|ignore|expect-error)/i.exec(sf.text);
    if (off) addAt(off.index, `${off[0]}: the type check stays on in a module. Fix the type instead.`);
    const directive = /^\s*\/\/\/\s*</m.exec(sf.text);
    if (directive) addAt(directive.index + directive[0].length - 1, '/// <…>: a module only has the types of its imports. Take the line out.');
    const source = /[#@]\s*source(?:Mapping)?URL/i.exec(sf.text);
    if (source) addAt(source.index, 'sourceURL, sourceMappingURL: the browser would load it. Take the line out.');
    const mark = /[#@]__[a-z_]+__/i.exec(sf.text);
    if (mark) addAt(mark.index, `${mark[0]}: a mark for the bundler, which then leaves calls out: the extension would not run the code that is read here. Take it out.`);
    // The names every module uses mean the same in all of them.
    const isDeclared = (id) => id.parent.name === id && (ts.isVariableDeclaration(id.parent) || ts.isBindingElement(id.parent) || ts.isImportSpecifier(id.parent) || (ts.isFunctionLike(id.parent) && !ts.isMethodDeclaration(id.parent)) || (ts.isParameter(id.parent) && 'body' in id.parent.parent));
    // Letters that look the same: only the label of a module, which people read, has any but ASCII (harness/description.mjs has its rule).
    const letters = (node) => {
        if (ts.isIdentifier(node) && /[^\x20-\x7e]/.test(node.text)) add(node, `${node.text}: names in the code are written with a-z, A-Z, 0-9, _ and $ only: letters of another alphabet can look the same.`);
        if (!isSdk && ts.isIdentifier(node) && GLOBALS.has(node.text) && isDeclared(node)) add(node, `${node.text}: the code of every module reads this as ${node.text} of the language. Give your own another name.`);
        const isText = ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);
        const other = isText && !isLabel(node) ? /[^\t\n\r\x20-\x7e]/u.exec(node.getText(sf)) : null;
        if (other) add(node, `${other[0]} (${codeOf(other[0])}): in the texts, selectors and regular expressions of the code, a character that is not on an English keyboard is written \\u…: letters of another alphabet can look the same. Only the module's label has them as they are. (doc/SITE-MODULES.md, "What a module can use")`);
        ts.forEachChild(node, letters);
    };
    letters(sf);
    return unknown;
}

const codeOf = (char) => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

/** Is it the text of a module's label? */
function isLabel(node) {
    const p = node.parent;
    return ts.isPropertyAssignment(p) && p.initializer === node && keyOfName(p.name) === 'label' && ts.isVariableDeclaration(p.parent.parent) && isSiteModule(p.parent.parent);
}

/** The widest line of a file of src/ or sdk/. */
const MAX_WIDTH = 200;

/**
 * What is refused in the text itself of a file of src/ or sdk/, before any
 * parser: [{index, message}]. Everywhere in it, comments and texts included,
 * so that no reader has to be right about where those end. The same rule and
 * the same examples (test/two-readers.json) hold where the Lotus extension is
 * built.
 */
function textProblems(text) {
    const out = [];
    // In a script the browser takes these for the start of a comment, and the bundler can; TypeScript reads an operator.
    const html = /<!--|-->/.exec(text);
    if (html) out.push({ index: html.index, message: `${html[0]}: the browser can read it as the start of a comment, and the type check reads it as code. Put spaces between the signs (a < !b, n-- > 0), and leave it out of comments and texts.` });
    // Letters, digits, signs, plain spaces and ends of lines only, none of those that browsers leave out.
    const hidden = /\r(?!\n)|(?![\t\n\r\x20-\x7e]|(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{M}\p{N}\p{P}\p{S}])[^]/u.exec(text);
    if (hidden?.[0] === '\r') out.push({ index: hidden.index, message: 'a hidden character (U+000D): a carriage return alone starts a new line of code, and a reviewer sees none. A line ends with LF, or with CR LF.' });
    else if (hidden) out.push({ index: hidden.index, message: `a hidden character (${codeOf(hidden[0])}): the code must read as it runs. Take it out, or write it as \\u….` });
    let index = 0;
    for (const line of text.split('\n')) {
        // (a tab is as wide as eight)
        const width = line.replace(/\t/g, ' '.repeat(8)).length;
        if (width > MAX_WIDTH) out.push({ index, message: `this line is ${width} columns wide: code far to the right is out of a reviewer's sight. At most ${MAX_WIDTH}: break it.` });
        index += line.length + 1;
    }
    return out;
}

const PLAIN = 'only .ts files are in src/ and sdk/ (no .js, .tsx, .d.ts, .json, no hidden directory, no link)';

/** What is wrong with a file of src/ or sdk/ before reading it, or null: only plain .ts files are there (the lint reads nothing else). */
export function fileProblem(rel) {
    if (!/^(src|sdk)\//.test(rel)) return null;
    if (/\.ts$/.test(rel) && !/\.d\.ts$/.test(rel) && !rel.split('/').some((p) => p === 'node_modules' || p.startsWith('.'))) return null;
    return PLAIN;
}

/** Problems of one file: [{line, message}]. `rel` is its path from the root `dir` of the repository, with "/". */
export function lintSource(rel, text, dir = root) {
    return problemsOf(rel, text, dir).map((p) => ({ ...p, message: plainLine(p.message) }));
}

function problemsOf(rel, text, dir) {
    const out = [];
    // The same thing is said once for a line.
    const say = (line, message) => {
        if (!out.some((p) => p.line === line && p.message === message)) out.push({ line, message });
    };
    const file = path.join(dir, rel);
    const sf = ts.createSourceFile(file, text, { languageVersion: ts.ScriptTarget.ES2022, impliedNodeFormat: undefined }, true, scriptKind(rel));
    const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const add = (node, message) => say(at(node), message);
    const addAt = (pos, message) => say(sf.getLineAndCharacterOfPosition(pos).line + 1, message);

    // On the text as it is in the file, whatever a parser makes of it.
    if (/^(src|sdk)\//.test(rel)) for (const p of textProblems(text)) addAt(p.index, p.message);

    // A file the parser cannot read is not checked: it fails.
    const said = (d, what) => addAt(d.start ?? 0, `${what}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
    for (const d of sf.parseDiagnostics) said(d, 'cannot parse');
    if (sf.parseDiagnostics.length) return out;

    const isModule = rel.startsWith('src/');
    const isSdk = rel.startsWith('sdk/');

    // On the text itself, comments included. (src/ and sdk/: allowList.)
    if (BUNDLED.test(rel)) text.split('\n').forEach((s, i) => {
        if (/source(Mapping)?URL/i.test(s)) say(i + 1, 'a source map comment (sourceMappingURL): it names files for the bundler to read, and has no place in a source file');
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
        ts.forEachChild(node, visit);
    };
    visit(sf);
    if (!isModule && !isSdk) return out;
    if (isSdk) numbered(sf, add);
    else {
        const { old, said } = versionOne(sf);
        for (const [node, message] of said) add(node, message);
        if (old) return out;
        fileShape(sf, rel, add);
    }
    const program = programOf(new Map([[file, sf]]), dir);
    const unknown = allowList(sf, program.getTypeChecker(), { isSdk, sdkDirs: [path.join(dir, 'sdk/'), path.join(root, 'sdk/')] }, add, addAt);
    // Types that do not hold would make the rest of the check guess.
    if (!out.length) for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)]) said(d, 'types');
    if (!out.length && unknown.length) add(unknown[0], ANY);
    return out;
}

/** Every file of a directory. `all`: hidden ones, node_modules and links too (src/ and sdk/, where none may be). */
function walk(dir, all) {
    if (!fs.existsSync(dir)) return [];
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!all && (e.name === 'node_modules' || e.name.startsWith('.'))) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(p, all));
        else if (all || EXT.test(e.name)) out.push({ file: p, plain: e.isFile() });
    }
    return out;
}

/** The lint of a tree: its problems, and the files it has read. */
function readTree(dir) {
    const problems = [];
    const files = new Set();
    for (const d of DIRS) {
        if ((d === 'src' || d === 'sdk') && fs.lstatSync(path.join(dir, d), { throwIfNoEntry: false })?.isDirectory() === false) {
            problems.push(`${d}: ${PLAIN}`);
            continue;
        }
        for (const { file, plain } of walk(path.join(dir, d), d === 'src' || d === 'sdk')) {
            const rel = path.relative(dir, file).split(path.sep).join('/');
            const bad = fileProblem(rel) ?? (!plain && /^(src|sdk)\//.test(rel) ? PLAIN : null);
            if (bad) {
                problems.push(`${rel}: ${bad}`);
                continue;
            }
            files.add(rel);
            for (const p of lintSource(rel, fs.readFileSync(file, 'utf8'), dir)) problems.push(`${rel}:${p.line}: ${p.message}`);
        }
    }
    return { problems, files };
}

export function lintTree(dir = root) {
    return readTree(dir).problems;
}

/** The lint for what goes into the extension: its problems, and one line for each module that stays out because its network has no number yet. */
export function releaseCheck(dir = root) {
    const { problems, files } = readTree(dir);
    const list = problems.length ? null : listedModules(dir, { files });
    return { problems: list?.problems ?? problems, skipped: list?.skipped ?? [] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const args = process.argv.slice(2);
    if (args.some((a) => a !== '--release')) {
        console.error('npm run lint [-- --release]');
        process.exit(2);
    }
    const { problems, skipped } = releaseCheck();
    if (args.length) for (const s of skipped) console.log(s);
    for (const p of problems) console.error(p);
    if (problems.length) {
        console.error(`lint: ${problems.length} problem(s)`);
        process.exit(1);
    }
    console.log('lint: ok');
}
