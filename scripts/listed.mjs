// SPDX-License-Identifier: MIT
// The modules of the list (src/modules/index.ts), read from the text of the
// files: no code of a module runs here.
//
// Which file an import leads to is the compiler's answer, with the options of
// the lint, from the file that imports. Every file reached that way must be
// one the lint has read; and the files are compared with those the bundler
// takes for the same module. Any difference is an error.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { isNewNetwork, newNetworkNotice } from '../harness/networks.mjs';
import { optionsFor } from './options.mjs';
import { INDEX, isSiteModule, saysOf } from './shapes.mjs';

const SDK = 'sdk/index.ts';
const toPosix = (p) => p.split(path.sep).join('/');

/** The files of `dir`, parsed once each. */
function reader(dir) {
    const known = new Map();
    const options = optionsFor(dir);
    return {
        parse(rel) {
            if (!known.has(rel)) known.set(rel, ts.createSourceFile(path.join(dir, rel), fs.readFileSync(path.join(dir, rel), 'utf8'), ts.ScriptTarget.ES2022, true));
            return known.get(rel);
        },
        /** The file an import of `rel` leads to, from `dir`, or null. */
        resolve(rel, spec) {
            const to = ts.resolveModuleName(spec, path.join(dir, rel), options, ts.sys).resolvedModule?.resolvedFileName;
            return to ? toPosix(path.relative(dir, path.resolve(dir, to))) : null;
        },
    };
}

/** The imports of a file: [{spec, names: [{name, as}], types}]. `types`: only types, gone when the code runs. */
function importsOf(sf) {
    return sf.statements.filter((s) => (ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier).map((s) => {
        const names = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : null;
        return {
            spec: s.moduleSpecifier.text,
            names: names && ts.isNamedImports(names) ? names.elements.map((e) => ({ name: (e.propertyName ?? e.name).text, as: e.name.text })) : [],
            types: ts.isImportDeclaration(s) ? !!s.importClause?.isTypeOnly : s.isTypeOnly,
        };
    });
}

/** The module a file holds: {name, id, platform}, its id and its platform as written, or null. */
function moduleOf(sf) {
    const d = sf.statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations]).find(isSiteModule);
    if (!d) return null;
    const { id = null, platform = null } = saysOf(d.initializer);
    return { name: d.name.text, id, platform };
}

/** The files the bundler takes for one module, from `dir`. Imports of types only are gone, any other import is taken even if nothing uses it. */
export function bundledFiles(dir, file) {
    // Loaded here: the lint of a file does not need it.
    const { buildSync } = createRequire(import.meta.url)('esbuild');
    const { metafile } = buildSync({
        absWorkingDir: dir,
        entryPoints: [file],
        bundle: true,
        write: false,
        metafile: true,
        format: 'esm',
        alias: { 'lotus-site-sdk': path.join(dir, SDK) },
        tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
        logLevel: 'silent',
    });
    return Object.keys(metafile.inputs);
}

/**
 * The modules that go into the extension, of a tree the lint accepts:
 * `built` ({name, file, platform}); `skipped`, one line for each module whose
 * network has no number yet; and `problems`, when that cannot be told.
 * `files`: the files the lint has read, from `dir`.
 */
export function listedModules(dir, { files, bundled = bundledFiles }) {
    const problems = [];
    const built = [];
    const skipped = [];
    const { parse, resolve } = reader(dir);
    const done = () => ({ built, skipped, problems });
    const list = files.has(INDEX) ? parse(INDEX).statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations]).find((d) => d.name.getText() === 'MODULES')?.initializer : null;
    if (!list || !ts.isArrayLiteralExpression(list)) {
        problems.push(`${INDEX}: MODULES, the list of the modules, is not there.`);
        return done();
    }
    const from = new Map(importsOf(parse(INDEX)).flatMap((i) => i.names.map((n) => [n.as, { name: n.name, file: resolve(INDEX, i.spec) }])));
    const listed = new Set();
    const ids = new Map(); // id -> the file of the module that has it
    for (const { text } of list.elements) {
        const { file, name } = from.get(text) ?? {};
        const module = file && files.has(file) ? moduleOf(parse(file)) : null;
        if (!module || module.name !== name || module.platform === null) problems.push(`${INDEX}: MODULES: ${text}: there is no 'export const ${text}: SiteModule = { … }' in ${file ?? 'the file it is imported from'}.`);
        else if (listed.has(file)) problems.push(`${INDEX}: MODULES: ${text} is there twice.`);
        else if (path.posix.dirname(file) !== path.posix.dirname(INDEX)) problems.push(`${file}: a module is a file beside the list: src/modules/${path.posix.basename(file)}. Other files it uses may be in a folder.`);
        else if (isNewNetwork(module.platform)) {
            const notice = newNetworkNotice(module.platform);
            skipped.push(notice.includes(';') ? `${notice}. Not in this build.` : `${notice}, not in this build`);
        } else built.push({ name, file, platform: module.platform });
        if (module && !listed.has(file)) {
            if (ids.has(module.id)) problems.push(`${file}: id '${module.id}' is the id of ${ids.get(module.id)} already. Each module has its own.`);
            else ids.set(module.id, file);
        }
        listed.add(file);
    }
    for (const f of [...files].sort()) {
        const module = f.startsWith('src/') && !listed.has(f) ? moduleOf(parse(f)) : null;
        if (module) problems.push(`${f}: ${module.name} is a module and is not in the list. Add it to MODULES (${INDEX}).`);
    }
    /** The files a module is made of. `types`: also those it takes only types from. */
    const reached = (file, types) => {
        const all = new Set([file]);
        for (const f of all) for (const i of files.has(f) ? importsOf(parse(f)) : []) if (types || !i.types) all.add(resolve(f, i.spec) ?? `'${i.spec}' of ${f}`);
        return all;
    };
    for (const { file } of built) {
        for (const f of reached(file, true)) {
            const module = files.has(f) ? moduleOf(parse(f)) : null;
            if (!files.has(f)) problems.push(`${file}: it uses ${f}, a file the lint has not read.`);
            else if (module && f !== file && isNewNetwork(module.platform)) problems.push(`${file}: it uses ${f}, a module that is not in this build (${newNetworkNotice(module.platform)}). Put what both need in a file of its own.`);
        }
        const read = reached(file, false);
        const taken = new Set(bundled(dir, file, [...read]));
        for (const f of taken) if (!read.has(f)) problems.push(`${file}: the bundler takes ${f} for it, a file this check did not find.`);
        for (const f of read) if (!taken.has(f)) problems.push(`${file}: this check found ${f} for it, a file the bundler does not take.`);
    }
    return done();
}
