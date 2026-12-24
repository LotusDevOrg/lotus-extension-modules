// SPDX-License-Identifier: MIT
// What a module says of itself (id, label, platform, matches, origins),
// read from its source text. The module is never run: a maintainer builds
// the developer extension of somebody else's pull request, and that must
// not run their code on the machine. So these fields must be written as
// plain literals in the module's own object, and anything else is refused.
//
// The host permissions of the developer extension come from the `matches`
// read here and checked here, not from what the module answers at run time.
import path from 'node:path';
import ts from 'typescript';
import { ID_RE, ORIGIN_RE, hasUnseen, matchProblem, plainLine } from '../harness/patterns.mjs';

const MAX_LABEL = 60;
const TEXTS = ['id', 'label', 'platform'];
const LISTS = ['origins', 'matches'];

export class FactsError extends Error {}

/** The expression inside parentheses, `as`, `satisfies` and `<T>`. */
function unwrap(node) {
    let n = node;
    while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n))) n = n.expression;
    return n;
}

const isExported = (st) => !!ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** The exported constants that are written as an object with a `scan` and a `matches`. */
function moduleObjects(sf) {
    const out = [];
    for (const st of sf.statements) {
        if (!ts.isVariableStatement(st) || !isExported(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) continue;
        for (const d of st.declarationList.declarations) {
            const o = unwrap(d.initializer);
            if (!ts.isIdentifier(d.name) || !o || !ts.isObjectLiteralExpression(o)) continue;
            const names = o.properties.map((p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null));
            if (names.includes('scan') && names.includes('matches')) out.push({ exportName: d.name.text, object: o });
        }
    }
    return out;
}

/** {exportName, id, label, platform, origins, matches} of a module's source. Throws a FactsError with every problem. */
export function moduleFacts(rel, text) {
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const problems = [];
    const at = (node) => `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
    const found = moduleObjects(sf);
    if (found.length !== 1) {
        throw new FactsError(`${rel}: must hold one "export const <name>: SiteModule = { id: …, scan(…) {…}, … }", found ${found.length}`);
    }
    const [{ exportName, object }] = found;
    const facts = { exportName };
    const seen = new Set();
    for (const p of object.properties) {
        if (ts.isSpreadAssignment(p)) {
            problems.push(`${at(p)}: "...": write the fields of the module out`);
            continue;
        }
        if (!ts.isIdentifier(p.name) && !ts.isStringLiteral(p.name)) {
            problems.push(`${at(p)}: a computed field name`);
            continue;
        }
        const name = p.name.text;
        if (!TEXTS.includes(name) && !LISTS.includes(name)) continue;
        if (seen.has(name)) problems.push(`${at(p)}: ${name} is written twice`);
        seen.add(name);
        const v = ts.isPropertyAssignment(p) ? unwrap(p.initializer) : null;
        if (TEXTS.includes(name)) {
            if (v && ts.isStringLiteralLike(v)) facts[name] = v.text;
            else problems.push(`${at(p)}: ${name} must be a plain string, written here`);
        } else if (v && ts.isArrayLiteralExpression(v) && v.elements.every((e) => ts.isStringLiteralLike(e))) facts[name] = v.elements.map((e) => e.text);
        else problems.push(`${at(p)}: ${name} must be a list of plain strings, written here`);
    }
    for (const name of [...TEXTS, ...LISTS]) if (!seen.has(name)) problems.push(`${rel}: no ${name}`);

    if (facts.id !== undefined && !ID_RE.test(facts.id)) problems.push(`${rel}: id ${JSON.stringify(facts.id)}: lower case letters, digits and "-", 2 to 32 characters`);
    if (facts.label !== undefined && (!facts.label.trim() || facts.label.length > MAX_LABEL)) problems.push(`${rel}: label: 1 to ${MAX_LABEL} characters`);
    else if (facts.label !== undefined && hasUnseen(facts.label)) problems.push(`${rel}: label: it holds a control character, or one that is not seen`);
    if (facts.matches?.length === 0) problems.push(`${rel}: matches: at least one match pattern`);
    for (const m of facts.matches ?? []) if (matchProblem(m)) problems.push(`${rel}: ${matchProblem(m)}`);
    for (const o of facts.origins ?? []) if (!ORIGIN_RE.test(o)) problems.push(`${rel}: origin ${JSON.stringify(o)}: https://<host>, no path, no "*"`);
    if (problems.length) throw new FactsError(problems.map(plainLine).join('\n'));
    return facts;
}

/** The path of a module's file, from the repository root. */
export const moduleFile = (name) => path.posix.join('src/modules', `${name}.ts`);
