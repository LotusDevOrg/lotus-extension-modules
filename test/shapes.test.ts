// SPDX-License-Identifier: MIT
// @vitest-environment node
// How a module is written (scripts/shapes.mjs): the lint knows a few shapes
// and refuses the rest. The examples here are generated: every way of keeping
// something outside functions, in every place it could stand, and every way
// of changing a list the function did not make. What is accepted is listed.
import { describe, expect, it } from 'vitest';
import { descriptionProblems } from '../harness/description.mjs';
import { LANGUAGE } from '../scripts/allowed.mjs';
import { lintSource } from '../scripts/lint.mjs';

const HEAD = "import { SDK_VERSION, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';\n";
// (the examples are written in one line each: how wide a line may be is not their subject)
const lint = (code: string) => lintSource('src/modules/example.ts', HEAD + code).filter((p) => !p.message.includes('columns wide'));
const messages = (code: string) => lint(code).map((p) => p.message).join('\n');
/** The lines the lint accepts, of many linted at once. (That a file holds one module is left aside here.) */
function accepted(lines: readonly string[]): string[] {
    const problems = lint(lines.join('\n')).filter((p) => !p.message.includes('a file holds one module'));
    expect(problems.filter((p) => /cannot parse|types:/.test(p.message))).toEqual([]);
    const refused = new Set(problems.map((p) => p.line));
    return lines.filter((_, i) => !refused.has(i + 2)); // HEAD takes the first line
}

describe('outside functions', () => {
    it('something kept from one scan to the next, however it is written', () => {
        for (const code of [
            "const SEL = { list: ['a'] satisfies string[] } as const;\nexport const x = () => SEL.list.push('b');",
            "const L: string[] = ['a'] as const;\nexport const x = () => L.push('b');",
            "const L: string[] = ['a'];\nexport const x = () => L.push('b');",
            'export default new Set();',
            "export default ['a'];",
            'export default { seen: [] };',
            "const S: ReadonlySet<string> = new Set(['a']);\nexport const x = () => S.size;",
            "const S: ReadonlySet<string> & { more?: Set<string> } = new Set(['a']);\nexport const x = () => S.size;",
            "const LIST = ['a'] as const;\nexport function x() { const h: { f(l: readonly string[]): void } = { f(l: string[]) { l.push('b'); } }; h.f(LIST); }",
            "const SEEN = new Set<string>();\nexport const x = () => { const s = SEEN; s.add('a'); };",
            "const make = () => { const s = new Set<string>(); return () => s.add('a'); };\nexport const x = make();",
            "const NEXT = ['a', 'b'].values();\nexport const x = () => NEXT.next();",
            'let n = 0;\nexport const x = () => ++n;',
        ]) expect(lint(code).length, code).toBeGreaterThan(0);
    });

    it('nothing that could change is kept, in any place, however it is wrapped', () => {
        const values = [
            '[]', "['a']", '{}', '{ a: [] }', 'new Set()', "new Set(['a'])", 'new Map()', "['a'].values()", 'Object.keys({})', 'Object.freeze([])', '(() => { let n = 0; return () => ++n; })()', '/a/g', '/a/y', '/a/gi',
            "new URL('https://x.com')", "'a'.split('')", 'null', 'undefined', '`a${1}`', "'a' + 'b'", '(1, [])', '{ get a() { return []; } }', '{ a() { return 1; } }', "{ ['a']: 1 }", '{ __proto__: [] }', '[, 1]', "{ a: 1, 'a': 2 }", 'function* () { yield 1; }',
        ];
        const wraps = [
            (v: string) => v, (v: string) => `(${v})`, (v: string) => `${v} as const`, (v: string) => `${v} satisfies unknown`, (v: string) => `${v} as unknown`, (v: string) => `[${v}] as const`, (v: string) => `{ a: ${v} } as const`,
            (v: string) => `{ a: ${v} satisfies unknown } as const`, (v: string) => `{ a: ${v} as const } as const`, (v: string) => `[...${v}] as const`, (v: string) => `{ ...${v} } as const`, (v: string) => `true ? ${v} : ${v}`,
        ];
        const places = [
            (w: string, i: number) => `export const x${i} = ${w};`,
            (w: string, i: number) => `const x${i}: ReadonlySet<string> = ${w};`,
            (w: string, i: number) => `export const x${i}: unknown = ${w};`,
            (w: string) => `export default ${w.startsWith('{') || w.startsWith('function') ? `(${w})` : w};`,
            (w: string, i: number) => `let x${i} = ${w};`,
            (w: string, i: number) => `export var x${i} = ${w};`,
            (w: string, i: number) => `const { a: x${i} } = { a: ${w} };`,
            (w: string, i: number) => `const [x${i}] = [${w}];`,
            (w: string, i: number) => `enum X${i} { a = ${w} }`,
            (w: string, i: number) => `namespace X${i} { export const a = ${w}; }`,
            (w: string, i: number) => `class X${i} { static a = ${w}; }`,
            (w: string, i: number) => `if (true) { const x${i} = ${w}; }`,
            (w: string) => `void (${w});`,
            (w: string, i: number) => `export const x${i}: SiteModule = { sdk: SDK_VERSION, id: 'site', label: 'a', platform: 'new:site', origins: [], matches: ['https://a.example/*'], scan: () => [], extra: ${w} };`,
            (w: string, i: number) => `export const x${i}: SiteModule = { sdk: SDK_VERSION, id: 'site', label: 'a', platform: 'new:site', origins: ${w}, matches: ['https://a.example/*'], scan: () => [] };`,
            (w: string, i: number) => `export const x${i}: SiteModule = { sdk: SDK_VERSION, id: 'site', label: 'a', platform: 'new:site', origins: [], matches: ['https://a.example/*'], scan: () => [], ...(${w}) };`,
        ];
        const lines = places.flatMap((place) => wraps.flatMap((wrap) => values.map((v) => ({ place, w: wrap(v) })))).map(({ place, w }, i) => place(w, i));
        expect(lines.length).toBeGreaterThan(5000);
        const ok = accepted(lines).map((l) => l.replace(/x\d+/, 'x'));
        const list = (w: string) => `export const x: SiteModule = { sdk: SDK_VERSION, id: 'site', label: 'a', platform: 'new:site', origins: ${w}, matches: ['https://a.example/*'], scan: () => [] };`;
        const written = ['[]', "['a']", '{}', '{ a: [] }'];
        expect(ok.sort()).toEqual([...written.flatMap((v) => [`${v} as const`, `[${v}] as const`, `{ a: ${v} } as const`].map((w) => `export const x = ${w};`)), list('[]')].sort());
    });

    it('constants written out, functions, types and the module are what there is', () => {
        expect(
            accepted([
                "const A = 'a';", 'const B = `b`;', 'const C = -1.5;', 'const D = true;', 'const E = /^[a-z]+$/iu;', "const F = ['a', ['b', 2, false, /c/]] as const;", "export const G = { a: 'a', 'b-c': { d: [1, 2] }, 3: /x/ } as const;",
                'function f() { return 1; }', 'export function g(this_: string) { return this_; }', 'export const h = (a: string) => a;', 'const i = function (a: string) { return a; };', 'interface J { a: string }', 'export type L = string;', ';',
            ]).length,
        ).toBe(14);
        for (const code of ['const f: () => number = () => 1;', 'export { A };', "export * from './twitter';", "import './twitter';", "import * as t from './twitter';", "import t from './twitter';", 'function* g() { yield 1; }', "const M = [SDK_VERSION] as const;", 'const M: readonly SiteModule[] = [];']) {
            expect(lint(code).length, code).toBeGreaterThan(0);
        }
    });

    it('says in one sentence what to write instead', () => {
        expect(messages('const SEEN = new Set<string>();')).toMatch(/^SEEN: outside functions, a constant is .* inside the function that uses it/);
        expect(messages('export default 1;')).toMatch(/^export default: give it a name/);
        expect(messages('for (const a of []) a;')).toMatch(/put the rest in a function/);
    });
});

describe('the SiteModule object', () => {
    const field: Record<string, string> = { sdk: 'SDK_VERSION', id: "'site'", label: "'A'", platform: "'new:site'", origins: "['https://a.example']", matches: "['https://a.example/*']", scan: '() => []', itemSelector: "'article'", scanItem: '() => null', scanPage: '() => []' };
    const module = (over: Record<string, string>, more = '') => `export const x: SiteModule = { ${Object.entries({ ...field, ...over }).map(([k, v]) => `${k}: ${v}`).join(', ')}${more} };`;

    it('has its own fields, each in its form', () => {
        expect(lint(module({}))).toEqual([]);
        expect(lint(`const SEL = { post: 'article' } as const;\n${module({ sdk: '2', itemSelector: 'SEL.post' })}`)).toEqual([]);
        expect(lint(module({}).replace('scan: () => []', 'scan(page: Page, url: URL) { return page.querySelector("a") && url ? [] : []; }'))).toEqual([]);
        const values = ['A', 'A.b', 'f()', "'a' + 'b'", '`a${1}`', "['a'][0]", 'null', "'a' as 'a'", "('a')", '[A]', "[...['a']]", "['a', f()]", "['a'] as const", 'new Set()', '() => []', '1', '{}'];
        const lines = Object.keys(field).flatMap((k) => values.map((v) => module({ [k]: v })));
        const ok = accepted(lines.map((l, i) => l.replace(' x:', ` x${i}:`)));
        // Functions, and a selector by the name of its constant (whose text is read where it is written: none here).
        expect(ok.map((l) => l.replace(/ x\d+:/, ' x:'))).toEqual(['scan', 'scanItem', 'scanPage'].map((k) => module({ [k]: '() => []' })));
    });

    it('its label is for people: real letters, of one alphabet in a word, and none that is there to look like another', () => {
        const said = (label: string) => messages(module({ label: `'${label}'` }));
        for (const label of ['X (Twitter)', 'Caf\u00e9 \u2013 posts', 'Ek\u015fi S\u00f6zl\u00fck', '\u30cb\u30b3\u30cb\u30b3\u52d5\u753b', 'LINE\u30de\u30f3\u30ac', '\u0412\u041a\u043e\u043d\u0442\u0430\u043a\u0442\u0435', '\u77e5\u4e4e', '\uce74\ud398', 'note\uff08\u30ce\u30fc\u30c8\uff09', '\u30ab\u30af\u30e8\u30e0\u30fb\u5c0f\u8aac', '\\u77e5\\u4e4e', "O\\'Reilly"]) expect(said(label), label).toBe('');
        for (const label of [
            '\u0425 (Twitter)', // a Cyrillic letter that reads as X
            '\u0422witter', '\u03a7', 'Tw\u0456tter', // Cyrillic T, Greek X, Cyrillic i
            '\uff38', '\ud835\udd4f', // the X of other sizes and styles
            'X\\u202e', 'X\\u200b', 'X\u0338', '\u13a2', // characters that do not show, a mark on a letter, Cherokee
            '', ' ', ' X', 'X\\n(Twitter)', 'a'.repeat(41), 'Vote & win <b>',
        ]) expect(said(label), label).toMatch(/label|hidden character/);
    });

    it('its label holds one alphabet in a word, and no letter that does not show', () => {
        const said = (label: string) => descriptionProblems({ id: 'site', label, platform: 'new:site', origins: [], matches: ['https://a.example/*'], has: ['scan'] }).map(([, why]) => why).join('\n');
        // Beside Latin letters only Japanese, Chinese or Korean, and nothing of those that is a mere stroke.
        for (const label of ['LINE\u30de\u30f3\u30ac', 'pixiv\u5c0f\u8aac', 'Naver\ube14\ub85c\uadf8', '\u0986\u09a8\u09a8\u09cd\u09a6 \u09e7', 'Prothom Alo \u09aa\u09cd\u09b0\u09a5\u09ae \u0986\u09b2\u09cb', '4chan', 'Ameba\u30d6\u30ed\u30b0 2', '\u4e00\u4f11 \u3007', 'pixiv', 'LINE', 'X', '5ch', '2\u3061\u3083\u3093\u306d\u308b', 'FC2\u30d6\u30ed\u30b0', 'LINE\u30cb\u30e5\u30fc\u30b9',
            '\u30cb\u30b3\u30cb\u30b3\u52d5\u753b', '\u306f\u3066\u306a\u30d6\u30ed\u30b0', '\u30a2\u30e1\u30fc\u30d0\u30d6\u30ed\u30b0 (Ameba)', '\u516c\u5f0fLINE', 'LINE \u30c8\u30fc\u30af', '\u0414\u0437\u0435\u043d 2']) expect(said(label), label).toBe('');
        const refused = ([
            ['Bengali zeros', 'G\u09e6\u09e6gle'], ['Hebrew', 'G\u05e1\u05e1gle'], ['Arabic', 'Te\u0627egram'], ['Arabic digits', 'Site \u0661'], ['Thai', 'Site\u0e50'], ['Bengali zeros in a Latin word of a Bengali label', 'G\u09e6\u09e6gle \u0986\u09a8\u09a8\u09cd\u09a6'],
            ['a Han stroke', 'Te\u4e28egram'], ['a Han stroke alone', '\u4e28\u4e00'], ['the Han zero', 'G\u3007\u3007gle'], ['another stroke', 'Te\u4e85egram'], ['a Hangzhou numeral', 'Te\u3021egram'], ['a part of a Korean letter', 'Te\u1175egram'], ['a click letter', 'Te\u01c0egram'],
            // With a digit beside it, a Cyrillic letter is no more itself than alone.
            ['Cyrillic O, 2', '\u041e2'], ['Cyrillic Kh, 1', '\u04251'], ['4, Cyrillic S', '4\u0421'], ['Greek X, 2', '\u03a72'],
            // Nothing of another writing stands between Latin letters, whatever it looks like...
            ...[...'\u5de5\u30a8\u30ed\u53e3\u30ce\u4e00\u30fc\u30cb\u4e8c\u30c8\u535c\u30e1\u4e59\u4e01\u5341\uc774\u30de'].flatMap((c) => [[`${c} between Latin letters`, `Te${c}egram`], [`${c} and a digit between them`, `Te${c}1gram`], [`${c} around Latin letters`, `${c}g${c}`]]),
            // ...and at the edge none that passes for one of them.
            ...[...'\u4e28\u4e85\u4e3f\u30ce\u3007\u53e3\u30ed\u5de5\u30a8\u30c8\u535c\u30fc'].flatMap((c) => [[`${c} for the last letter`, `Gmai${c}`], [`${c} for the first`, `${c}witter`], [`${c}, then Japanese`, `Gmai${c}\u516c\u5f0f`]]),
            ['Cyrillic and Hebrew', '\u0432\u05e1'], ['Cyrillic and Japanese', '\u0432\u30de'],
        ] as Array<[string, string]>);
        expect(refused.filter(([, label]) => !/label/.test(said(label))).map(([name]) => name)).toEqual([]);
        // Letters that do not show: named, and never offered in the place of another.
        for (const c of ['115F', '1160', '3164', 'FFA0', '034F', '17B4', '00AD', 'FE0F']) {
            const letter = String.fromCharCode(parseInt(c, 16));
            for (const label of [`Site${letter}`, letter, `\uce74\ud398${letter}`]) {
                expect(said(label), c).toContain(`U+${c}`);
                expect(said(label), c).not.toMatch(/write|[\u115f\u1160\u3164\uffa0\u034f\u17b4\u00ad\ufe0f]/);
            }
        }
        expect(messages(module({ label: "'Site\\u115F'" }))).toContain('U+115F');
        expect(messages(module({ label: "'G\u09e6\u09e6gle'" }))).toMatch(/label/);
        expect(said('LINE\u30c8\u30fc\u30af')).toMatch(/"\u30c8" beside a Latin letter .*space/);
        // What is wrong is named, with what to write in its place.
        for (const [label, why] of [
            ['X\uff08Twitter\uff09', '"\uff08" (U+FF08): write "("'], // the wide brackets are for Japanese
            ['Mixi\u30fbnews', '"\u30fb" (U+30FB)'],
            ['\u30a2\u30cb\u30e1\uff01', '"\uff01" (U+FF01): write "!"'],
            ['\uff2c\uff29\uff2e\uff25\u30de\u30f3\u30ac', '"\uff2c" (U+FF2C): write "L"'],
            ['\uff71\uff92\uff8c\uff9e\u30ed', '"\uff71" (U+FF71): write "\u30a2"'],
            ['\u30cb\u30b3\u30cb\u30b3\u2605', '"\u2605" (U+2605)'],
        ]) expect(said(label), label).toContain(why);
    });

    it('and nothing else', () => {
        for (const more of [', extra: 1', ', ...{}', ", ['id']: 'b'", ", id: 'b'", ', get label() { return 1; }', ', *scanPage() {}', ', async scanPage() {}', ', label']) expect(lint(module({}, more)).length, more).toBeGreaterThan(0);
    });
});

describe('in functions', () => {
    it('only what a function made itself can change', () => {
        const calls: Record<string, string[]> = { list: ["push('b')", 'pop()', 'reverse()', 'sort()'], set: ["add('b')", "delete('b')"], map: ["set('b', ['c'])", "delete('b')"] };
        const others: Record<string, string[]> = {
            list: ['given', '(given)', 'given!', 'given.slice()', "maps.get('a')!", "(maps.get('a') ?? [])", '[given][0]', 'alias', 'again', 'taken', 'either', 'cast', 'held.list', 'Array.from(given)', 'given.filter((s) => s)'],
            set: ['sets', 'aliasSet', 'new Set(given)', 'held.set', '[sets][0]'],
            map: ['maps', 'aliasMap', 'new Map(maps)', 'held.map'],
        };
        const before = "const alias = given; let again = ['a']; const [taken] = [given]; const either = given.length ? ['a'] : given; const cast = given satisfies string[]; const aliasSet = sets; const aliasMap = maps; const held = { list: given, set: sets, map: maps };";
        const line = (body: string, i: number) => `export function f${i}(given: string[], sets: Set<string>, maps: Map<string, string[]>) { ${before} ${body}; return [alias, again, taken, either, cast, aliasSet, aliasMap, held]; }`;
        const bad = Object.entries(others).flatMap(([type, names]) => names.flatMap((n) => calls[type].flatMap((c) => [`${n}.${c}`, `(() => ${n}.${c})()`, `const { ${/^\w+/.exec(c)![0]}: m } = ${n}; m`])));
        // `before` holds one `satisfies`, which is refused by itself: left out of the lines that must pass.
        const plain = (l: string) => l.replace(' satisfies string[]', '');
        expect(bad.length).toBeGreaterThan(150);
        expect(accepted(bad.map((b, i) => plain(line(b, i))))).toEqual([]);
        const good = ["const mine = ['a']; mine.push('b')", 'const mine: string[] = []; given.forEach((g) => mine.push(g))', '[...given].sort()', '([...given]).reverse()', "const mine = new Set<string>(given); mine.add('b'); mine.delete('a')", "const mine = new Map(maps); mine.set('b', given)"];
        const lines = good.map((g, i) => plain(line(g, i)));
        expect(accepted(lines)).toEqual(lines);
    });

    it('the names that change something are those the list gives to Array, Set and Map alone', () => {
        const only = (all: string, reading: string) => [...LANGUAGE.get(all)!].filter((n) => !LANGUAGE.get(reading)!.has(n)).sort();
        expect([only('Array', 'ReadonlyArray'), only('Set', 'ReadonlySet'), only('Map', 'ReadonlyMap')]).toEqual([['pop', 'push', 'reverse', 'sort'], ['add', 'delete'], ['delete', 'set']]);
    });

    it('a form that is not in the short list is refused', () => {
        const forms = [
            'for (const k in given) return k;', 'do { return 1; } while (true);', 'a: for (;;) break a;', 'throw given;', 'debugger;', 'class A {}', 'enum A { b }', 'return void 0;', 'return new.target;', "return 'a' in given;", 'return given instanceof Object;',
            'return String`a`;', 'return 10n;', 'return function* () { yield 1; };', 'return { *a() { yield 1; } };', 'return given satisfies unknown;', 'return import("./twitter");', 'return class {};', 'return <unknown>given;', 'return async () => 1;', 'delete given.a;', 'return Set<string>;',
        ];
        expect(accepted(forms.map((f, i) => `export function f${i}(given: { a?: string }) { ${f} }`))).toEqual([]);
        const good = [
            'for (const c of given) { if (c === "a") continue; else break; } return 1;', 'for (let i = 0; i < given.length; i++) { given.at(i); } return 1;', 'let i = 0; while (i < 3) { i += 1; } return i;', 'switch (given.length) { case 1: return "a"; default: return "b"; }',
            'try { return new URL(given); } catch { return null; }', 'const { postId, ...rest } = { postId: 1, more: 2 }; const [a, , b = 1] = [1, 2, 3]; return [postId, rest, a, b];', 'return typeof given === "string" ? !given : -1;', 'return `${given}, ${(given ?? "a")!}`;', 'const f = (a: string, ...more: string[]) => ({ a, more }); return f(given);',
        ];
        const lines = good.map((f, i) => `export function f${i}(given: string) { ${f} }`);
        expect(accepted(lines)).toEqual(lines);
    });
});
