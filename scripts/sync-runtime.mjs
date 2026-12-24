// SPDX-License-Identifier: MIT
// The button files of the Lotus extension in this repository
// (dev-extension/runtime): copies of the files that draw the buttons, so the
// developer extension shows the real ones. The code is the extension's, token
// for token; a copy differs in two ways only, both made here (publicCopy): it
// starts with the license header, and a remark in brackets that names a
// release or a file that is not in this repository is left out of a comment.
//
//   node scripts/sync-runtime.mjs            check: every file is the one the lock names (no network, no private access)
//   node scripts/sync-runtime.mjs --from <checkout of the Lotus sources> [--ref <git ref>]
//                                            maintainers: copy the files again (of the working tree, or of <git ref>) and write the lock
//
// FILES names every file that may be copied, and why it can be public.
// Nothing else is copied: a file with an import that is not in this list, or
// with a word of FORBIDDEN or INTERNAL, is refused before anything is written. To change
// a file, change it in the extension, then copy it again: the check fails on
// a copy edited here.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUNTIME_DIR = 'dev-extension/runtime';
export const LOCK_FILE = 'dev-extension/runtime.lock.json';
/** Where the files are in a checkout of the Lotus sources. */
const SOURCE = 'extension/src';

/** The files copied (path under the extension's sources and under dev-extension/runtime/), and what each does. */
export const FILES = {
    'content/runtime.ts': 'Finds where the buttons go with a module, places them, asks for counts, reports a click. Sends four messages; what answers them is not in it.',
    'content/schedule.ts': 'Spreads the work over time on a busy page: timers only.',
    'content/view.ts': 'The look of the two buttons: DOM elements and one style sheet.',
    'content/words.ts': 'The words on the buttons, in the 11 languages.',
    'core/format.ts': 'Writes and reads amounts ("1.2k").',
    'core/lang.ts': 'Which of the 11 languages to use for a browser language.',
    'core/lru.ts': 'A map of limited size, for the counts on screen.',
    'core/words.ts': 'Looks up a word in a language, English when it is missing.',
};

/** Files of this repository the copies import in place of the extension's own (not copied). */
export const OWN = ['core/ext.ts', 'modules/types.ts', 'core/site-module.ts'];

/** What no copied file may hold (code, not comments). */
export const FORBIDDEN = [
    /@wallet\b/, /@shared\b/, /\bstorage\s*\??\.\s*(local|session|sync)\b/, /\bindexedDB\b/, /\bcrypto\b/, /\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/,
    /\b(chrome|browser)\s*\./, /\b(mnemonic|passphrase|private_?key|secret_?key|seed_?phrase|xpriv)\b/i, /\bsign(Tx|Transaction|Message|Hash|ature)\b/i,
];

/** The first lines of every copy. */
export const HEADER = `// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
`;

/** What no copied file may hold anywhere, comments included: it would mean nothing here. */
const INTERNAL = [
    /\b\d+\.\d+\.\d+\b/, /\b(since|before|until|as of) v?\d+\.\d+\b/, // a release (or a network address)
    /[\w.+-]+@[\w-]+\.\w+/, /https?:\/\/(?!www\.w3\.org\/)[a-z0-9]/i, // a person, a server
    /(^|[\s"'`(])(~|\/(srv|home|root|tmp|var|etc|usr|opt|mnt|Users))\//m, /\b(feat|fix|hotfix|integ|release|wip|origin)\/[\w.-]+/, // a path, a branch
    /\b(lotusd|TODO|FIXME|XXX)\b/,
];
const FILE_NAME = /(?:[\w-]+\/)*[\w-]+\.(?:tsx?|mjs|cjs|js|json|md|html|css|svg|png|rs|cpp|h|py|sh|ya?ml|toml)\b/g;

/** The first thing in a text that is internal, or null. */
function internalIn(text) {
    for (const re of INTERNAL) {
        const m = re.exec(text);
        if (m) return m[0].trim();
    }
    return (text.match(FILE_NAME) ?? []).find((f) => !(f in FILES) && !OWN.includes(f)) ?? null;
}

export class SyncError extends Error {}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** Where the comments of a source file are: [start, end], in order, each once. */
function commentsOf(text) {
    const sf = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
    const at = new Map();
    const visit = (n) => {
        for (const r of [...(ts.getLeadingCommentRanges(text, n.getFullStart()) ?? []), ...(ts.getTrailingCommentRanges(text, n.getEnd()) ?? [])]) at.set(r.pos, r.end);
        n.getChildren(sf).forEach(visit);
    };
    visit(sf);
    return [...at].sort((a, b) => a[0] - b[0]);
}

/** The code of a source file, token by token, without comments and spacing. */
export function tokensOf(text) {
    const sf = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
    const out = [];
    const visit = (n) => {
        if (ts.isJSDoc(n)) return;
        const inside = n.getChildren(sf);
        if (inside.length) inside.forEach(visit);
        else out.push(n.getText(sf));
    };
    visit(sf);
    return out;
}

/** A file of the extension as it is published here: the header, and its comments without internal remarks. */
export function publicCopy(text) {
    // Lines of "//" comments one below the other are one comment: a remark may go over lines.
    const blocks = [];
    for (const [a, b] of commentsOf(text)) {
        const last = blocks.at(-1);
        if (last && /^\n[ \t]*$/.test(text.slice(last[1], a))) last[1] = b;
        else blocks.push([a, b]);
    }
    let out = '';
    let at = 0;
    for (const [a, b] of blocks) {
        out += text.slice(at, a) + text.slice(a, b).replace(/(?:[ \t]*\n[ \t]*(?:\/\/|\*))?[ \t]*\(([^()]*)\)/g, (remark, words) => (internalIn(words) ? '' : remark));
        at = b;
    }
    return HEADER + out + text.slice(at);
}

/** The text of a source file without its comments. */
export function withoutComments(text) {
    const cut = commentsOf(text);
    const chars = text.split('');
    for (const [a, b] of cut) for (let i = a; i < b; i++) if (chars[i] !== '\n') chars[i] = ' ';
    return chars.join('');
}

/** Every module name a file imports, in any form; null for one that is not a string literal. */
export function importsOf(text) {
    const sf = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
    const out = [];
    const lit = (n) => (n && ts.isStringLiteralLike(n) ? n.text : null);
    const visit = (n) => {
        if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) out.push(lit(n.moduleSpecifier));
        if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) out.push(lit(n.moduleReference.expression));
        if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) out.push(lit(n.arguments[0]));
        if (ts.isImportTypeNode(n)) out.push(ts.isLiteralTypeNode(n.argument) ? lit(n.argument.literal) : null);
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** Why a file may not be copied (empty: it may). */
export function problemsOf(rel, text) {
    const out = [];
    for (const spec of importsOf(text)) {
        if (spec === null) {
            out.push(`${rel}: an import that is not a string literal`);
            continue;
        }
        const target = spec.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)) + '.ts' : null;
        if (!target || !(target in FILES || OWN.includes(target))) out.push(`${rel}: imports ${spec}, which is not one of the files that are copied`);
    }
    const code = withoutComments(text);
    for (const re of FORBIDDEN) {
        const m = re.exec(code);
        if (m) out.push(`${rel}:${code.slice(0, m.index).split('\n').length}: "${m[0]}" has no place in a button file`);
    }
    const internal = internalIn(text.startsWith(HEADER) ? text.slice(HEADER.length) : text);
    if (internal) out.push(`${rel}: "${internal}" means nothing in this repository: change that comment in the extension`);
    return out;
}

/** Problems of the copies in `dir`: a file missing, changed, or not in the list. */
export function checkRuntime(dir = root) {
    const out = [];
    const base = path.join(dir, RUNTIME_DIR);
    let lock;
    try {
        lock = JSON.parse(fs.readFileSync(path.join(dir, LOCK_FILE), 'utf8')).files;
    } catch (e) {
        return [`${LOCK_FILE}: ${e.message}`];
    }
    if (Object.keys(lock).sort().join() !== Object.keys(FILES).sort().join()) out.push(`${LOCK_FILE}: does not name the files of scripts/sync-runtime.mjs`);
    for (const rel of Object.keys(FILES)) {
        const f = path.join(base, rel);
        if (!fs.existsSync(f)) {
            out.push(`${RUNTIME_DIR}/${rel}: missing`);
            continue;
        }
        const data = fs.readFileSync(f);
        if (sha256(data) !== lock[rel]?.copy) out.push(`${RUNTIME_DIR}/${rel}: not the file the lock names (a copy is never edited here)`);
        if (!data.toString('utf8').startsWith(HEADER)) out.push(`${RUNTIME_DIR}/${rel}: no license header`);
        out.push(...problemsOf(rel, data.toString('utf8')));
    }
    for (const e of fs.readdirSync(base, { recursive: true, withFileTypes: true })) {
        if (e.isDirectory()) continue;
        const rel = path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join('/');
        if (!(rel in FILES) && !OWN.includes(rel)) out.push(`${RUNTIME_DIR}/${rel}: not a file this directory may hold`);
    }
    return out;
}

/** Copy the files from a checkout of the Lotus sources: its working tree, or `ref` of its git repository. */
export function sync(from, ref, dir = root) {
    const read = (rel) => (ref ? execFileSync('git', ['-C', from, 'show', `${ref}:${SOURCE}/${rel}`], { maxBuffer: 1 << 26 }) : fs.readFileSync(path.join(from, SOURCE, rel)));
    const files = Object.keys(FILES).map((rel) => {
        const source = read(rel);
        return [rel, Buffer.from(publicCopy(source.toString('utf8'))), source];
    });
    const problems = files.flatMap(([rel, data, source]) => [
        ...problemsOf(rel, data.toString('utf8')),
        ...(tokensOf(data.toString('utf8')).join('\0') === tokensOf(source.toString('utf8')).join('\0') ? [] : [`${rel}: the copy would not be the same code`]),
    ]);
    if (problems.length) throw new SyncError(`nothing copied:\n  ${problems.join('\n  ')}`);
    const changed = [];
    for (const [rel, data] of files) {
        const f = path.join(dir, RUNTIME_DIR, rel);
        if (fs.existsSync(f) && fs.readFileSync(f).equals(data)) continue;
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, data);
        changed.push(rel);
    }
    const lock = {
        about: 'SHA-256 of the button files of the Lotus extension: "source" as they are there, "copy" as they are here (scripts/sync-runtime.mjs). Published with permission, MIT.',
        files: Object.fromEntries(files.map(([rel, data, source]) => [rel, { source: sha256(source), copy: sha256(data) }])),
    };
    fs.writeFileSync(path.join(dir, LOCK_FILE), JSON.stringify(lock, null, 4) + '\n');
    return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const arg = (name) => {
        const i = process.argv.indexOf(name);
        return i < 0 ? undefined : process.argv[i + 1];
    };
    try {
        if (process.argv.includes('--from')) {
            const from = arg('--from');
            if (!from) throw new SyncError('--from <checkout of the Lotus sources>');
            const changed = sync(path.resolve(from), arg('--ref'));
            console.log(changed.length ? `runtime: copied ${changed.join(', ')}` : 'runtime: already up to date');
        }
        const problems = checkRuntime();
        if (problems.length) throw new SyncError(problems.join('\n'));
        console.log(`runtime: ok (${Object.keys(FILES).length} files, as the lock names them)`);
    } catch (e) {
        console.error(e instanceof SyncError ? e.message : e);
        process.exit(1);
    }
}
