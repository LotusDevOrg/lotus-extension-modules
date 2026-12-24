// SPDX-License-Identifier: MIT
// The networks the modules vote on (never runs a module: scripts/module-facts.mjs).
//
//   npm run networks         part of `npm run check`: a notice for each module whose network has no number yet
//   npm run check:release    for maintainers, before a commit of this repository goes into the
//                            extension: the same, and such a module is refused
//
// A module for a new network can be written, tested and merged. A vote needs
// the number, so the module goes into the extension only once it has one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { noNumber, plainLine } from '../harness/patterns.mjs';
import { FactsError, moduleFacts, moduleFile } from './module-facts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = 'src/modules/index.ts';

/** The platforms that have a number, from the text of sdk/index.ts. */
export function platforms(dir = root) {
    const m = /RANK_PLATFORMS = \[([^\]]*)\]/.exec(fs.readFileSync(path.join(dir, 'sdk/index.ts'), 'utf8'));
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
}

/** The entries of the list MODULES: {name, file}, with file null for one that is not an import of ./<file>. */
function listed(dir) {
    const sf = ts.createSourceFile(INDEX, fs.readFileSync(path.join(dir, INDEX), 'utf8'), ts.ScriptTarget.Latest, true);
    const from = new Map();
    let list = null;
    for (const st of sf.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) {
            const file = /^\.\/([\w-]+)$/.exec(st.moduleSpecifier.text)?.[1];
            for (const e of st.importClause.namedBindings.elements) if (file && !e.propertyName) from.set(e.name.text, file);
        }
        if (!ts.isVariableStatement(st)) continue;
        for (const d of st.declarationList.declarations) if (d.name.getText(sf) === 'MODULES' && d.initializer && ts.isArrayLiteralExpression(d.initializer)) list = d.initializer;
    }
    return list && list.elements.map((e) => ({ name: e.getText(sf), file: ts.isIdentifier(e) ? (from.get(e.text) ?? null) : null }));
}

/** `notices`: one for each module whose network has no number. `problems`: what could not be read. */
export function networks(dir = root) {
    const notices = [];
    const problems = [];
    const known = [...platforms(dir), 'entity'];
    const modules = listed(dir);
    if (!modules?.length) problems.push(`${INDEX}: no list "export const MODULES: SiteModule[] = [...]"`);
    for (const { name, file } of modules ?? []) {
        if (!file) {
            problems.push(`${INDEX}: ${name}: every module of the list is imported by its name from its own file, './<name>'`);
            continue;
        }
        const rel = moduleFile(file);
        try {
            const facts = moduleFacts(rel, fs.readFileSync(path.join(dir, rel), 'utf8'));
            if (facts.exportName !== name) problems.push(`${rel}: exports the module ${facts.exportName}, and ${INDEX} lists ${name}`);
            if (!known.includes(facts.platform)) notices.push(noNumber(facts.platform));
        } catch (e) {
            problems.push(e instanceof FactsError ? e.message : `${rel}: ${e.message}`);
        }
    }
    return { notices, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const release = process.argv.includes('--release');
    const { notices, problems } = networks();
    // (one line each, whatever a module says: GitHub reads commands from the output)
    const line = (s) => plainLine(s).replace(/%/g, ' ');
    for (const n of notices) {
        if (release) console.error(`refused: ${line(n)}`);
        else console.log(process.env.GITHUB_ACTIONS ? `::notice::${line(n)}` : `NOTICE: ${line(n)}`);
    }
    for (const p of problems) console.error(line(p));
    if (problems.length || (release && notices.length)) process.exit(1);
    console.log(notices.length ? 'networks: ok; the rest of each module is checked as usual' : 'networks: ok, each has its number');
}
