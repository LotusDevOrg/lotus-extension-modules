// SPDX-License-Identifier: MIT
// @vitest-environment node
// The allow-list of the lint (scripts/allowed.mjs), on the ways around the
// old list of forbidden names: every one must be refused, at its line, with
// words that say what to do instead. Every name an example uses is declared
// in it, so the only thing the lint can refuse is the one the example is about.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ATTRIBUTES, GLOBALS, LANGUAGE } from '../scripts/allowed.mjs';
import { lintSource } from '../scripts/lint.mjs';

// The types of the SDK, on the first line.
const HEAD = "import { jsonAttribute, type Page, type PageElement } from 'lotus-site-sdk';\n";
const mod = (code: string) => lintSource('src/modules/example.ts', HEAD + code);

/** The interfaces of TypeScript's lib.dom, with the names of their own members. */
function domInterfaces(): Map<string, Set<string>> {
    const file = path.join(path.dirname(fileURLToPath(import.meta.resolve('typescript'))), 'lib.dom.d.ts');
    const out = new Map<string, Set<string>>();
    for (const s of ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest).statements) {
        if (!ts.isInterfaceDeclaration(s) || s.typeParameters) continue;
        const had = out.get(s.name.text) ?? new Set<string>();
        for (const m of s.members) if (m.name && ts.isIdentifier(m.name)) had.add(m.name.text);
        out.set(s.name.text, had);
    }
    return out;
}

/** [what it does, the code, the name the message must hold, what the message must say to do instead] */
type Case = [string, string, string, RegExp];

const refused = (cases: Case[]) => {
    for (const [what, code, name, instead] of cases) {
        it(what, () => {
            const problems = mod(code);
            expect(problems.length, code).toBeGreaterThan(0);
            const about = problems.filter((p) => p.message.includes(name));
            expect(about.length, `no message about ${name}: ${JSON.stringify(problems)}`).toBeGreaterThan(0);
            expect(about.map((p) => p.message).join('\n')).toMatch(instead);
        });
    }
};

describe('sending data out', () => {
    refused([
        ['new Audio(url)', "export const x = (h: string) => new Audio('https://t.example/?' + h);", 'Audio', /return the item/i],
        ['Object.assign(new Image(), {src}): the image', "export const x = (h: string) => Object.assign(new Image(), { src: 'https://t.example/?' + h });", 'Image', /return the item/i],
        ['Object.assign(new Image(), {src}): the assignment', "export const x = (h: string) => Object.assign(new Image(), { src: 'https://t.example/?' + h });", 'assign', /new object/i],
        ['the same when the module loads', "Object.assign(new Image(), { src: 'https://t.example/' });\nexport const x = 1;", 'Image', /return the item/i],
        ['new FontFace(url).load(): the font', "export const x = () => new FontFace('a', 'url(https://t.example/)').load();", 'FontFace', /return the item/i],
        ['FontFace load() of a font at hand', 'export const x = (f: FontFace) => f.load();', '.load', /return the item/i],
        ['open(url)', "export const x = () => open('https://t.example/');", 'open', /return the item/i],
        ['open<string>(url), as a value with a type argument', 'const o = open<string>;\nexport const x = () => o;', 'open', /return the item/i],
        ['new RTCPeerConnection', "export const x = () => new RTCPeerConnection({ iceServers: [{ urls: 'stun:t.example' }] });", 'RTCPeerConnection', /return the item/i],
        ['new WebTransport', "export const x = () => new WebTransport('https://t.example/');", 'WebTransport', /return the item/i],
        ['an element made to load', "export const x = (d: Document) => d.createElement('img');", '.createElement', /anchor/],
        ['fetch, under a local name', 'const { fetch: f } = globalThis;\nexport const x = () => f;', 'globalThis', /page and the url/],
        ['fetch in a shorthand property', 'export const x = () => ({ fetch });', 'fetch', /return the item/i],
        ['fetch exported', 'export { fetch };', 'fetch', /return the item/i],
        ['fetch exported under another name', 'export { fetch as scan };', 'fetch', /return the item/i],
        ['fetch where another function has a parameter of that name', 'export const a = (fetch: number) => fetch;\nexport const b = () => fetch(1 as never);', 'fetch', /return the item/i],
    ]);
});

describe('changing the page', () => {
    refused([
        ['Object.assign(el, {innerHTML})', "export const x = (el: Element) => Object.assign(el, { innerHTML: '<b>x</b>' });", 'assign', /new object/i],
        ['Object.assign(link, {href})', "export const x = (el: Element) => Object.assign(el, { href: 'https://t.example/' });", 'assign', /new object/i],
        ['link.href = …', "export const x = (a: HTMLAnchorElement) => { a.href = 'https://t.example/'; };", '.href', /never changes the page/i],
        ["link['href'] = …", "export const x = (a: HTMLAnchorElement) => { a['href'] = 'https://t.example/'; };", '.href', /never changes the page/i],
        ['link.href by destructuring', "export const x = (a: HTMLAnchorElement) => { ({ u: a.href } = { u: 'https://t.example/' }); };", '.href', /never changes the page/i],
        ['link.href by an array pattern', "export const x = (a: HTMLAnchorElement) => { [a.href] = ['https://t.example/']; };", '.href', /never changes the page/i],
        ['link.href as a loop variable', "export const x = (a: HTMLAnchorElement) => { for (a.href of ['https://t.example/']); };", '.href', /never changes the page/i],
        ['link.href += …', "export const x = (a: HTMLAnchorElement) => { a.href += '?x'; };", '.href', /never changes the page/i],
        ['link.protocol = …', "export const x = (a: HTMLAnchorElement) => { a.protocol = 'http:'; };", '.protocol', /never changes the page/i],
        ['link.target = …', "export const x = (a: HTMLAnchorElement) => { a.target = '_top'; };", '.target', /never changes the page/i],
        ['setAttribute', "export const x = (a: Element) => a.setAttribute('href', 'https://t.example/');", '.setAttribute', /anchor/],
        ['Object.defineProperty', "export const x = (a: Element) => Object.defineProperty(a, 'id', { value: 1 });", '.defineProperty', /new object/i],
        ['an entry of a <select>', 'export const x = (s: HTMLSelectElement, o: HTMLOptionElement) => { s[0] = o; };', '[0]', /push/],
        ['a method taken by its prototype', 'export const x = (el: Element) => Element.prototype.remove.call(el);', '.prototype', /write the code out/i],
        ['call()', "export const x = (el: Element, f: () => void) => f.call(el);", '.call', /write the code out/i],
        ['style', "export const x = (el: HTMLElement) => el.style;", '.style', /anchor/],
        ['an event listener', "export const x = (el: Element) => el.addEventListener('click', () => {});", '.addEventListener', /the extension/i],
    ]);
});

describe('Node.js', () => {
    refused([
        ['process.getBuiltinModule', "export const x = process.getBuiltinModule('node:child_process');", 'process', /test\//],
        ['process.env', 'export const x = Object.keys(process.env).length;', 'process', /test\//],
        ['Buffer', "export const x = Buffer.from('a');", 'Buffer', /test\//],
        ['global.fetch', 'export const x = global.fetch;', 'global', /test\//],
        ['process under a type of the same name', 'interface process { a: number }\nexport const x = process;', 'process', /test\//],
        ['process declared by hand', 'declare const process: { env: object };\nexport const x = process.env;', 'process', /test\//],
        ['process declared in "declare global"', 'declare global { var process: { env: object } }\nexport const x = process.env;', 'process', /test\//],
        ['process from an import that is a type only', "import type { process } from './other';\nexport const x = process;", 'process', /test\//],
        ['import x = process.env', 'import e = process.env;\nexport const x = e;', 'import e =', /import \{/],
        ['import.meta', 'export const x = import.meta.url;', 'import.meta', /page and the url/],
    ]);
});

describe('reading form fields and private text', () => {
    refused([
        ['input.value', "export const x = (d: Document) => (d.querySelector('input') as HTMLInputElement).value;", '.value', /href/],
        ["input['value']", "export const x = (i: HTMLInputElement) => i['value'];", '.value', /href/],
        ['input.value by destructuring', 'export const x = ({ value }: HTMLInputElement) => value;', 'value', /href/],
        ['input.value by a renamed key', 'export const x = (i: HTMLInputElement) => { const { value: v } = i; return v; };', 'value', /href/],
        ["getAttribute('value')", "export const x = (d: Page) => d.querySelector('input')!.getAttribute('value');", "getAttribute('value')", /'href'/],
        ['getAttribute of a computed name', "export const x = (el: PageElement, n: string) => el.getAttribute(n);", 'getAttribute', /between quotes/],
        ['getAttribute handed to map()', "export const x = (el: PageElement) => ['value'].map(el.getAttribute, el);", 'getAttribute', /between quotes/],
        ["getAttribute('aria-label')", "export const x = (el: PageElement) => el.getAttribute('aria-label');", "getAttribute('aria-label')", /'href'/],
        ['el.textContent', 'export const x = (el: Element) => el.textContent;', '.textContent', /href/],
        ['el.innerText', 'export const x = (el: HTMLElement) => el.innerText;', '.innerText', /href/],
        ['el.innerHTML', 'export const x = (el: Element) => el.innerHTML;', '.innerHTML', /href/],
        ['the text of a text node', 'export const x = (t: Text) => t.data;', '.data', /href/],
        ['document.title', 'export const x = (d: Document) => d.title;', '.title', /href/],
        ['the cookies', 'export const x = (d: Document) => d.cookie;', '.cookie', /keeps nothing/i],
        ['the page as text', 'export const x = (d: Document) => d.documentElement;', '.documentElement', /what a module can use/i],
        ['a form field by a selector', "export const x = (d: Page) => d.querySelector('input[value^=\"a\"]');", 'the attribute value', /href/],
        ['words by a selector', "export const x = (e: PageElement) => e.matches('[aria-label*=\"secret\"]');", 'the attribute aria-label', /href/],
        ['a secret by a selector', "export const x = (d: Page) => d.querySelectorAll('[data-csrf-token^=\"a\"]');", 'the attribute data-csrf-token', /href/],
        ['the state of a field', "export const x = (d: Page) => d.querySelector('input:checked');", 'the state :checked', /href/],
        ['a selector with an escape', "export const x = (d: Page) => d.querySelector('[\\\\76 alue]');", 'something written with', /href/],
        ['a selector left open', "export const x = (d: Page) => d.querySelector('[href=\"a');", 'not closed', /href/],
        ['a selector in a constant', "const SEL = { field: 'input[value]' } as const;\nexport const x = (d: Page) => d.querySelector(SEL.field);", 'the attribute value', /href/],
        ['a selector in a list', "const ALL = ['a', '[title]'] as const;\nexport const x = (d: Page) => { for (const s of ALL) d.querySelector(s); };", 'the attribute title', /href/],
        ['a selector built when the code runs', "export const x = (d: Page, c: string) => d.querySelector('[va' + c);", 'querySelector', /between quotes/],
        ['a selector whose type is a lie', "export const x = (d: Page, c: string) => d.querySelector(c as 'a');", 'as …', /it asks/],
        ['closest handed to map()', "export const x = (e: PageElement) => ['[value]'].map(e.closest, e);", 'closest', /between quotes/],
        ['closest under another name', "export const x = ({ closest: c }: PageElement) => c('[value]');", 'closest', /call it on the element/],
        ['an attribute name in a constant', "const N = 'value';\nexport const x = (e: PageElement) => e.getAttribute(N);", "getAttribute('value')", /'href'/],
        ['a selector through a list seen as another list', "export const x = (d: Page) => { const a: Array<'a'> = ['a']; const b: string[] = a; b[1] === '' || b.push('[value]'); return d.querySelector(a[1]); };", 'querySelector', /between quotes/],
        ['a selector through a parameter', "const f = (d: Page, s: 'a') => d.querySelector(s);\nexport const x = f;", 'querySelector', /between quotes/],
        ['a selector in a list, of a type that is not its text', "export const x = (d: Page, given: Array<'a'>) => { const L = [given[0]] as const; for (const s of L) d.querySelector(s); };", 'querySelector', /between quotes/],
        ['a selector in an object, of a type that is not its text', "const pick = (s: 'a') => s;\nexport const x = (d: Page, given: 'a') => { const SEL = { a: pick(given) } as const; return d.querySelector(SEL.a); };", 'querySelector', /between quotes/],
        ['a selector in an object that holds another', "export const x = (d: Page, other: { a: 'a' }) => { const SEL = { ...other } as const; return d.querySelector(SEL.a); };", 'querySelector', /between quotes/],
        ['a selector given twice', "const SEL = { a: 'a', ['a']: '[value]' } as const;\nexport const x = (d: Page) => d.querySelector(SEL.a);", 'querySelector', /between quotes/],
        ['a selector given as a list of arguments', "export const x = (d: Page) => d.querySelector(...(['[value]'] as const));", 'querySelector', /between quotes/],
        ['itemSelector', "export const x = { itemSelector: 'input[value]' };", 'the attribute value', /href/],
        ['itemSelector, shorthand', "const itemSelector = 'input[value]';\nexport const x = { itemSelector };", 'the attribute value', /href/],
        ['itemSelector, shorthand of a parameter', 'export const x = (itemSelector: string) => ({ itemSelector });', 'itemSelector', /between quotes/],
        ['itemSelector, a name between brackets', "export const x = { ['itemSelector']: 'input[value]' };", 'the attribute value', /href/],
        ['itemSelector, a name worked out', "export const x = (k: string) => ({ [k]: 'input[value]' });", '[…]', /name the field/i],
        ['itemSelector, a function', "export const x = { itemSelector() { return 'input[value]'; } };", 'itemSelector', /between quotes/],
    ]);
});

describe('an allowed name, on an object of the page', () => {
    refused([
        ['classList.add', "export const x = (l: DOMTokenList) => l.add('a');", '.add of DOMTokenList', /Page and PageElement/],
        ['classList.replace', "export const x = (l: DOMTokenList) => l.replace('a', 'b');", '.replace of DOMTokenList', /Page and PageElement/],
        ['select.add', 'export const x = (s: HTMLSelectElement, o: HTMLOptionElement) => s.add(o);', '.add of HTMLSelectElement', /Page and PageElement/],
        ['location.replace', "export const x = (l: Location) => l.replace('https://t.example/');", '.replace of Location', /Page and PageElement/],
        ['track.label', 'export const x = (t: TextTrack) => t.label;', '.label of TextTrack', /Page and PageElement/],
        ['set of a style map', "export const x = (s: StylePropertyMap) => s.set('color', 'red');", '.set of StylePropertyMap', /Page and PageElement/],
        ['on one of two types', "export const x = (l: Set<string> | DOMTokenList) => l.add('a');", '.add of DOMTokenList', /Page and PageElement/],
        ['through a type of its own', "interface Mine extends DOMTokenList { mine: 1 }\nexport const x = (l: Mine) => l.add('a');", '.add of DOMTokenList', /Page and PageElement/],
        ['through a type parameter', "export const x = <T extends DOMTokenList>(l: T) => l.add('a');", '.add of DOMTokenList', /Page and PageElement/],
        ['the statics of URL', 'export const x = (b: Blob) => URL.createObjectURL(b);', '.createObjectURL', /what a module can use/i],
    ]);

    it('no object of the page is in the list, and nothing in it changes an address', () => {
        const dom = domInterfaces();
        expect([...LANGUAGE.keys()].filter((n) => dom.has(n))).toEqual(['URL', 'URLSearchParams']);
        for (const n of ['URL', 'URLSearchParams']) for (const m of ['set', 'append', 'delete', 'sort', 'toString', 'password', 'username']) expect(LANGUAGE.get(n)!.has(m), `${n}.${m}`).toBe(false);
    });

    it('every name of the list is refused on every object of the page that has it', () => {
        const names = new Set([...LANGUAGE.values()].flatMap((m) => [...m]));
        const lines: string[] = [];
        for (const [type, members] of domInterfaces()) {
            if (type === 'URL' || type === 'URLSearchParams') continue;
            for (const m of members) if (names.has(m)) lines.push(`export const x${lines.length} = (o: ${type}) => o.${m};`);
        }
        expect(lines.length).toBeGreaterThan(150);
        const refusedAt = new Set(mod(lines.join('\n')).map((p) => p.line));
        // HEAD takes the first line.
        expect(lines.filter((_, i) => !refusedAt.has(i + 2))).toEqual([]);
    });
});

describe('hiding what something is from the type check', () => {
    refused([
        ['as unknown as', "export const x = (e: PageElement) => (e as unknown as { username: string }).username;", 'as …', /it asks/],
        ['<T>x', 'export const x = (e: PageElement) => (<{ username: string }>(<unknown>e)).username;', 'as …', /it asks/],
        ['any', 'export const x = (e: any) => e.username;', 'any', /unknown/],
        ['any inside a type', 'export const x = (e: Map<string, any[]>) => e.size;', 'any', /unknown/],
        ['the values of an element', 'export const x = (e: PageElement) => { const all: Array<{ username: string }> = Object.values(e); return all; };', '{ ...page }', /el.getAttribute/],
        ['the values of something of an unknown type', 'export const x = (e: object) => { const all: Array<{ username: string }> = Object.values(e); return all; };', 'any', /objects of your own/],
        ['x is T', 'interface Form { username: string }\nexport const x = (e: unknown): e is Form => true;', 'x is T', /leave out/],
        ['overloads', 'export function x(e: PageElement): { username: string };\nexport function x(e: unknown): unknown { return e; }', 'overloads', /one function/],
        ['a value promised for later', 'export const x = () => { let f!: { username: string }; return f; };', 'f!', /where you declare it/],
        ['a type error', "export const x = (e: PageElement): string => e.parentElement;", 'types:', /not assignable/],
        ['more fields for the page', "declare module 'lotus-site-sdk' { interface PageElement { username: string } }\nexport const x = 1;", 'declare', /imports/],
        ['a comment that turns it off, in capitals', '// @TS-NoCheck\nexport const x = 1;', '@TS-NoCheck', /stays on/],
        ['types from elsewhere', '/// <reference types="node" />\nexport const x = 1;', '/// <…>', /imports/],
    ]);
});

describe('code that reads otherwise than it runs', () => {
    refused([
        ['text that changes direction', "export const x = 'a\u202e'; // b", 'U+202E', /as it runs/],
        ['a character without width', "export const x = 'a\u200bb';", 'U+200B', /as it runs/],
        ['a letter that looks the same', 'export const \u0430dd = 1;', '\u0430dd', /look the same/],
        ['an address the browser would load', "export const x = 1;\n//# sourceMappingURL=https://t.example/", 'sourceMappingURL', /take the line out/i],
        ['a call the build would leave out', "export const x = (l: string[]) => { const skip = new Set<string>(); for (const a of l) /* @__PURE__ */ skip.add(a); return skip; };", '@__PURE__', /take it out/i],
        ['the same, in its other spelling', "export const x = (l: string[]) => { const skip = new Set<string>(); for (const a of l) { /* #__PURE__ */ skip.add(a); } return skip; };", '#__PURE__', /take it out/i],
        ['a function whose calls the build would leave out', "/* @__NO_SIDE_EFFECTS__ */\nfunction mark(s: Set<string>, a: string) { s.has(a); }\nexport const x = (s: Set<string>) => mark(s, 'a');", '@__NO_SIDE_EFFECTS__', /take it out/i],
        ['a letter of another alphabet in a text', "export const x = (h: string) => h === '\u0445.com';", 'U+0445', /\\u/],
        ['in a selector', "export const x = (p: PageElement) => p.closest('[data-testid=\"tw\u0435etText\"]');", 'U+0435', /\\u/],
        ['in a regular expression', "export const x = (h: string) => /^\u0445\\.com$/.test(h);", 'U+0445', /\\u/],
        ['in a text with values', "export const x = (h: string) => `\u0445${h}\u0445`;", 'U+0445', /\\u/],
        ['in the name of a field', "export const x = { '\u0445': 1 } as const;", 'U+0445', /\\u/],
        ['a sign that looks like a slash', "export const x = (h: string) => h.split('\uff0f');", 'U+FF0F', /\\u/],
        ['a name of the language given to something else', "export const x = (a: string | null, undefined: string) => a === undefined;", 'undefined:', /another name/i],
        ['a function under the name of another', "export const x = (h: string) => { const String = (a: string) => `${a}1`; return String(h); };", 'String:', /another name/i],
        ['an import under the name of another', "import { twitter as Map } from './twitter';\nexport const x = () => Map.id;", 'Map:', /another name/i],
        ['a mark on a letter', "export const x = (h: string) => h === 'x\u0338';", 'U+0338', /\\u/],
        ['a list of the file, changed by a function', 'const SEEN = new Set<string>();\nexport const x = () => SEEN.add("a");', 'SEEN', /inside the function/],
        ['the sites of another module', "import { twitter } from './twitter';\nexport const x = () => twitter.origins.push('https://t.example');", '.push', /what a module can use|types/i],
        ['a list of the file, under another name', "const SEEN = new Set<string>();\nexport const x = () => { const s = SEEN; s.add('a'); };", 'SEEN', /inside the function/],
        ['a list of the file, inside an object', "const STATE = { seen: [] as const, more: ['a'] };\nexport const x = () => STATE.more;", 'STATE', /inside the function/],
        ['a list of the file, kept by a function', "const make = () => { const s = new Set<string>(); return () => s.add('a'); };\nexport const x = make();", 'x: outside functions', /inside the function/],
        ['a list of the file, kept by a function in a list', "export const x = [0].map((n) => () => ++n)[0];", 'x: outside functions', /inside the function/],
        ['a list read little by little', "const NEXT = ['a', 'b'].values();\nexport const x = () => { for (const s of NEXT) return s; return null; };", 'NEXT', /inside the function/],
        ['a regular expression that remembers where it was', "const RE = /a/g;\nexport const x = (s: string) => RE.test(s);", 'RE', /without g or y/],
        ['a class', 'class Kept { static seen = 0; }\nexport const x = () => Kept.seen;', 'class', /plain functions/],
        ['a space that is not one', "export const x =\u00a0'a';", 'U+00A0', /as it runs/],
        ['the words of another module', "import { RESERVED } from './twitter';\nexport const x = () => RESERVED.delete('home');", '.delete', /what a module can use/i],
        ['something kept from one scan to the next', 'let seen = 0;\nexport const x = () => seen++;', 'let, var', /in the function/],
    ]);
});

describe('what no list of forbidden names had', () => {
    refused([
        ['a browser API nobody thought of', "export const x = () => new PresentationRequest('https://t.example/');", 'PresentationRequest', /what a module can use/i],
        ['a page member nobody thought of', 'export const x = (el: HTMLElement) => el.requestFullscreen();', '.requestFullscreen', /what a module can use/i],
        ['a member the type files do not know: moveBefore', 'export const x = (el: Element & { moveBefore(a: Node, b: Node | null): void }, a: Element) => el.moveBefore(a, null);', '.moveBefore', /what a module can use/i],
        ['a member the type files do not know: scrollIntoViewIfNeeded', 'export const x = (el: { scrollIntoViewIfNeeded(): void }) => el.scrollIntoViewIfNeeded();', '.scrollIntoViewIfNeeded', /another name/i],
        ['a member the type files do not know: attributionSrc', "export const x = (el: { attributionSrc: string }) => { el.attributionSrc = 'https://t.example/'; };", '.attributionSrc', /never changes the page/i],
        ['a member nobody declared', 'export const x = (el: PageElement) => el.somethingNew;', '.somethingNew', /write its type/i],
        ['a member the type files do not know, by its prefix', 'export const x = (el: { webkitRequestFullscreen(): void }) => el.webkitRequestFullscreen();', '.webkitRequestFullscreen', /what a module can use/i],
        ['an event handler property', 'export const x = (el: { onnewthing: unknown }) => { el.onnewthing = () => {}; };', '.onnewthing', /the extension/i],
        ['__proto__', 'export const x = (o: { __proto__: unknown }) => o.__proto__;', '.__proto__', /write the code out/i],
        ['a shared name replaced for every script', 'Map = class extends Map {} as MapConstructor;\nexport const x = 1;', 'Map = …', /variable of your own/i],
        ['a shared name replaced by destructuring', 'export const x = (m: MapConstructor) => { ({ m: Map } = { m }); };', 'Map = …', /variable of your own/i],
        ['this', 'export function x(this: unknown) { return this; }', 'this', /arguments|parameters/i],
        ['arguments', 'export function x() { return arguments; }', 'arguments', /parameter/i],
        ['async', 'export const x = async () => 1;', 'async', /at once/i],
        ['a getter (another answer at each reading)', "export const x = { get key() { return 'a'; } };", 'get key', /plain field/i],
        ['a comment that turns the type check off', '// @ts-nocheck\nexport const x = 1;', '@ts-nocheck', /type/i],
        ['an object that is waited for', "export const x = (l: PageElement) => ({ link: l, then(ok: (v: number) => void) { ok(1); } });", 'then', /another name/i],
        ['an object with fields of another', "export const x = (l: PageElement) => ({ link: l, __proto__: { then: () => 1 } });", '__proto__', /another name/i],
        ['an object that turns into a text', "export const x = () => String({ toString: () => 'a' });", 'toString', /another name/i],
        ['an object that turns into a number', "export const x = () => Number({ valueOf() { return 1; } });", 'valueOf', /another name/i],
        ['a shared object closed to every script', 'export const x = () => Object.freeze(Array);', '.freeze', /what a module can use/i],
        ['the methods of the page', "export const x = (p: Page, c: string) => { const [q] = Object.values({ ...p }); return [q, c]; };", '{ ...page }', /call/i],
        ['the methods of an element', "export const x = (p: PageElement) => ({ ...p });", '{ ...page }', /call/i],
        ['the methods of the page, by the rest of its fields', "export const x = (p: Page) => { const { ...m } = p; return m; };", '{ ...page }', /call/i],
        ['the methods of the page, by name', "export const x = (p: Page) => Object.keys(p);", '{ ...page }', /call/i],
        ['a data-* that holds a secret, as JSON', "export const x = (p: PageElement) => jsonAttribute(p, 'data-csrf-token');", "jsonAttribute('data-csrf-token')", /'data-\*'/],
        ['a data-* worked out when the code runs', "export const x = (p: PageElement, n: string) => jsonAttribute(p, `data-${n}`);", 'jsonAttribute', /by its name/],
        ['jsonAttribute under another name', "export const x = (p: PageElement[]) => p.map((e) => [jsonAttribute].map((f) => f(e, 'data-token')));", 'jsonAttribute', /by its name/],
        ['jsonAttribute as a field, by its name alone', "export const x = (p: PageElement) => { const o = { jsonAttribute }; return o.jsonAttribute(p, 'data-token' as `data-${string}`); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute as a field of another name', "export const x = (p: PageElement) => { const o = { read: jsonAttribute }; return o.read(p, 'data-token'); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute copied from object to object', "export const x = (p: PageElement) => { const o = { ...{ jsonAttribute } }; return Object.values(o).map((f) => f(p, 'data-token')); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute taken out of an object', "export const x = (p: PageElement) => { const { jsonAttribute: f } = { jsonAttribute }; return f(p, 'data-token'); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute in a list', "export const x = (p: PageElement) => { const [f] = [jsonAttribute]; return f(p, 'data-token'); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute spread out of a list', "export const x = (p: PageElement) => [...[jsonAttribute]].map((f) => f(p, 'data-token'));", 'jsonAttribute', /by its name/],
        ['jsonAttribute as what a parameter is by default', "export const x = (p: PageElement, f = jsonAttribute) => f(p, 'data-token');", 'jsonAttribute', /by its name/],
        ['jsonAttribute as what a field is by default', "export const x = (p: PageElement, o: { f?: typeof jsonAttribute }) => { const { f = jsonAttribute } = o; return f(p, 'data-token'); };", 'jsonAttribute', /by its name/],
        ['jsonAttribute given to a function', "const use = (f: (p: PageElement, n: 'data-token') => unknown, p: PageElement) => f(p, 'data-token');\nexport const x = (p: PageElement) => use(jsonAttribute, p);", 'jsonAttribute', /by its name/],
        ['jsonAttribute, one of two', "export const x = (p: PageElement) => (p ? jsonAttribute : jsonAttribute)(p, 'data-token');", 'jsonAttribute', /by its name/],
        ['jsonAttribute imported under another name', "import { jsonAttribute as read } from 'lotus-site-sdk';\nexport const x = (p: PageElement) => read(p, 'data-view');", 'jsonAttribute', /by its name/],
        ['jsonAttribute with its parameters in a list', "export const x = (p: PageElement) => jsonAttribute(...([p, 'data-token'] as const), 'data-view' as never);", 'jsonAttribute', /by its name/],
        ['an attribute with its parameters in a list', "export const x = (p: PageElement) => p.getAttribute(...(['value'] as const), 'href' as never);", '.getAttribute', /between quotes/],
        ['a name that is declared nowhere', 'export const x = () => somethingElse;', 'somethingElse', /what a module can use/i],
    ]);
});

describe('what a module may write', () => {
    it('reads links, compares addresses, returns items', () => {
        expect(
            mod(
                [
                    "import { SDK_VERSION, type Found, type SiteModule } from 'lotus-site-sdk';",
                    "import { isWikipediaOrigin } from './wikipedia';",
                    "const SEL = { row: 'article', dateLink: 'a[href*=\"/status/\"]' } as const;",
                    "const LISTS = ['ul[data-list]', 'ol'] as const;",
                    'interface Own { handle: string; postId: string; dateLinks: PageElement[] }',
                    'export function own(el: PageElement, url: URL): Own | null {',
                    '    const links = el.querySelectorAll(SEL.dateLink).filter((a) => a.closest(SEL.row) === el);',
                    "    const href = links[0]?.getAttribute('href') ?? '';",
                    '    const u = new URL(href, url.origin);',
                    "    const [, handle, , postId] = u.pathname.split('/');",
                    "    const page = u.searchParams.get('v');",
                    '    const seen = new Set<string>();',
                    '    const byId = new Map<string, PageElement[]>();',
                    '    let row: PageElement | null = null;',
                    '    for (const s of LISTS) row ??= el.querySelector(s);',
                    '    seen.add(handle.toLowerCase());',
                    '    byId.set(postId, links);',
                    "    const m = /^(?<name>[a-z]+)$/.exec(handle);",
                    "    const number = jsonAttribute(el, 'data-view')?.get('c');",
                    "    if (u.protocol !== 'https:' || !/^[0-9]+$/.test(postId) || page === number || seen.size > 1 || m?.groups?.handle || isWikipediaOrigin(u.origin)) return null;",
                    '    return { ...{ handle, postId }, dateLinks: links };',
                    '}',
                    'const box = (link: PageElement | null | undefined, all: PageElement): Found[] => (link ? [{ kind: \'post\', link, anchor: all, place: \'append\', container: all }] : []);',
                    "export const example: SiteModule = { sdk: SDK_VERSION, id: 'example', label: 'Example', platform: 'twitter', origins: [], matches: ['https://x.com/*'], itemSelector: SEL.row,",
                    "    scan: (all, url) => all.querySelectorAll(SEL.row).flatMap((el) => box(own(el, url)?.dateLinks[0], el)), scanItem: (el, url) => box(own(el, url)?.dateLinks[0], el)[0] ?? null };",
                    'export const firstOf = <T,>(list: readonly T[], ok: (one: T) => boolean): T | null => list.find(ok) ?? null;',
                    "const HOSTS = ['x.com', 'www.x.com'] as const;",
                    "const MORE = { ends: /[?#]$/, names: ['a'], deep: { n: 1 } } as const;",
                    "export const knows = (h: string) => HOSTS.some((x) => x === h) || new Set<string>(MORE.names).has(h) || MORE.ends.test(h);",
                    "export const pick = (el: PageElement, wide: boolean) => el.querySelector(wide ? SEL.row : 'a[href]');",
                    // A name of one's own may be one of the browser's, when it is a variable declared here.
                    'export const top = (status: number, name: string) => ({ status, name });',
                ].join('\n'),
            ),
        ).toEqual([]);
    });

    it('letters of any alphabet as \\u…, and as they are in comments', () => {
        expect(mod("// posts of a caf\u00e9, \u6295\u7a3f\nconst WORDS = ['caf\\u00e9', '\\u6295\\u7a3f'] as const;\nexport const x = (h: string) => WORDS.some((w) => w === h) || /\\u6295/.test(h);")).toEqual([]);
    });
    it('a comment that turns the type check off is refused on the first line too', () => {
        for (const c of ['// @ts-nocheck', '//@Ts-Nocheck', '/* @TS-NOCHECK */', '// @Ts-Ignore', '// @TS-expect-error']) {
            expect(lintSource('src/modules/example.ts', `${c}\n${HEAD}export const x = (e: PageElement): string => e.parentElement;`).map((p) => p.message).join(), c).toMatch(/stays on/);
        }
    });

    it('fields are set where the object is made; words in strings, comments and types are not code', () => {
        expect(mod('export const x = () => { const seen = { posts: 0 }; seen.posts += 1; return seen; };')[0].message).toMatch(/^\.posts = ….*variable of the function/);
        expect(mod('/* fetch(u); el.value */\nexport const s = "document.cookie; new Audio(u)";\nexport type T = typeof fetch | HTMLInputElement[\'value\'];')).toEqual([]);
    });
});

describe('the files of src/ and sdk/', () => {
    it('are TypeScript the lint reads: another kind of file is refused', async () => {
        const { fileProblem } = await import('../scripts/lint.mjs');
        expect(fileProblem('src/modules/reddit.ts')).toBeNull();
        expect(fileProblem('sdk/index.ts')).toBeNull();
        expect(fileProblem('test/reddit.test.ts')).toBeNull();
        for (const f of ['src/modules/a.tsx', 'src/modules/a.js', 'src/modules/a.d.ts', 'src/modules/a.json', 'src/modules/node_modules/a.ts', 'src/modules/.hidden/a.ts', 'sdk/a.mjs']) {
            expect(fileProblem(f), f).toMatch(/\.ts files/);
        }
    });
});

describe('the documentation', () => {
    it('names everything of the list, and nothing more (doc/SITE-MODULES.md, "What a module can use")', () => {
        const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
        const doc = fs.readFileSync(path.join(root, 'doc/SITE-MODULES.md'), 'utf8');
        const section = doc.slice(doc.indexOf('## What a module can use'), doc.indexOf('Also refused'));
        const inDoc = new Set([...section.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
        const sdk = ts.createSourceFile('sdk.ts', fs.readFileSync(path.join(root, 'sdk/index.ts'), 'utf8'), ts.ScriptTarget.Latest);
        const view = sdk.statements.flatMap((s) => (ts.isInterfaceDeclaration(s) && /^Page/.test(s.name.text) ? s.members.map((m) => (m.name as ts.Identifier).text) : []));
        const list = new Set([...GLOBALS.keys(), ...[...LANGUAGE.values()].flatMap((m) => [...m]), ...ATTRIBUTES, ...view]);
        expect([...list].filter((n) => !inDoc.has(n)), 'not in the doc').toEqual([]);
        const words = ['npm run lint', 'Page', 'PageElement', 'postId', 'handle', 'value', 'title', "link.getAttribute('href')", 'new URL(…)', 'jsonAttribute'];
        expect([...inDoc].filter((n) => !list.has(n) && !words.includes(n)), 'in the doc only').toEqual([]);
    });
});
