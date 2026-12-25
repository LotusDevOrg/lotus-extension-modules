// SPDX-License-Identifier: MIT
// @vitest-environment node
// The source rules (scripts/lint.mjs, on the syntax tree) on small examples,
// including ways to hide an import or a refused name from a text scan. The
// allow-list itself: test/allow-list.test.ts.
import { describe, expect, it } from 'vitest';
import { lintSource, lintTree } from '../scripts/lint.mjs';

const mod = (code: string) => lintSource('src/modules/example.ts', code).map((p) => p.message);
const other = (code: string, rel = 'test/example.test.ts') => lintSource(rel, code).map((p) => p.message);

describe('lint', () => {
    it('this repository passes', () => {
        expect(lintTree()).toEqual([]);
    });

    it('a file it cannot parse fails', () => {
        expect(mod('const = ;').join()).toMatch(/cannot parse/);
        expect(other('import { from "x";').join()).toMatch(/cannot parse/);
    });

    it('no source map comment in what is bundled: it names files the bundler would read', () => {
        const map = 'sourceMappingURL=data:application/json;base64,e30=';
        for (const c of [`//# ${map}`, `//@ ${map}`, `/*# ${map} */`, '//# sourceMappingURL=other.map', '//# sourceURL=x']) {
            for (const rel of ['src/modules/a.ts', 'sdk/a.ts', 'harness/a.ts', 'dev-extension/a.ts', 'playground/a.ts']) expect(other(`export const a = 1;\n${c}\n`, rel).join(), `${rel}: ${c}`).toMatch(/sourceMappingURL/);
        }
    });

    it('no character in a module that a reviewer cannot see', () => {
        for (const c of ['\u001b', '\u202e', '\u2066', '\u200b', '\u0000', '\u009b']) expect(mod(`// a${c}b`).join(), JSON.stringify(c)).toMatch(/U\+[0-9A-F]{4}/);
        expect(mod("// アメーバ, é, 日本, tabs\tand\r\n// lines")).toEqual([]);
    });

    it('no code out of sight, far to the right', () => {
        const wide = `export const a = 1;${' '.repeat(180)}export const b = 2;\n`;
        for (const rel of ['src/modules/a.ts', 'sdk/a.ts']) expect(lintSource(rel, `// first\n${wide}`), rel).toContainEqual({ line: 2, message: expect.stringMatching(/218 columns wide/) });
        expect(mod(`export const a = 1;${'\t'.repeat(23)}export const b = 2;\n`).join()).toMatch(/222 columns wide/);
        expect(mod(`// ${'x'.repeat(197)}\nexport const a = 1;\n`)).toEqual([]);
    });

    it('nor one written as an escape in what a module says of itself', () => {
        const module = (label: string, match: string) => mod(`import { SDK_VERSION, type SiteModule } from 'lotus-site-sdk';
export const example: SiteModule = {
    sdk: SDK_VERSION, id: 'example', label: '${label}', platform: 'new:example', origins: ['https://example.com'], matches: ['${match}'], scan() { return []; },
};`);
        expect(module('Example', 'https://example.com/*')).toEqual([]);
        // (’ and – are among the signs of a label, which the message names)
        for (const c of ['\\u001b[2A\\u001b[J', '\\x07', '\\u009b2J', '\\u202e', '\\u{200b}', '\\n']) {
            expect(module('Example', `https://example.com/a${c}b/*`).join(), c).toMatch(/^match [ -~]*%E3/);
            expect(module(`Exa${c}mple`, 'https://example.com/*').join(), c).toMatch(/^label [ -~’–]*$/);
        }
    });

    it('what it prints holds no control character, and one line for each problem', () => {
        const out = other("import x from '@wallet/\\u001b[2J\\n::error::x';").join('');
        expect(out).toMatch(/wallet core/);
        expect(out).toMatch(/^[ -~]*$/);
    });

    it('no import of the wallet core, anywhere, in any form', () => {
        for (const rel of ['src/modules/a.ts', 'sdk/a.ts', 'test/a.test.ts', 'harness/a.ts', 'playground/a.ts', 'scripts/a.mjs']) {
            expect(other("import { x } from '@wallet/example';", rel).join(), rel).toMatch(/wallet core/);
            expect(other("export * from '@shared/example.js';", rel).join(), rel).toMatch(/wallet core/);
            expect(other("const m = await import('@wallet/x');", rel).join(), rel).toMatch(/wallet core/);
        }
        expect(other("import x = require('@wallet/x');").join()).toMatch(/wallet core/);
        expect(other("type T = import('@shared/example.js').ExampleType;").join()).toMatch(/wallet core/);
        expect(other("const m = require('@shared/x');", 'scripts/a.cjs').join()).toMatch(/wallet core/);
        // Hidden from a text scan: after a regex literal holding a quote, in a keyword context, in a template.
        expect(other("const r = /[\"']/; const m = await import('@wallet/x');").join()).toMatch(/wallet core/);
        expect(other("function f() { return /x/g.test('a') && import('@wallet/x'); }").join()).toMatch(/wallet core/);
        expect(other('const s = `${await import(\'@shared/x\')}`;').join()).toMatch(/wallet core/);
        // A module name that is not a string literal cannot be checked: it fails.
        expect(other('const m = await import(name);').join()).toMatch(/not a string literal/);
        expect(other('const m = await import(`@wal${"let"}/x`);').join()).toMatch(/not a string literal/);
        expect(other('const m = require(name);', 'scripts/a.cjs').join()).toMatch(/not a string literal/);
        // Words in strings and comments are not imports.
        expect(other("const s = \"import x from '@wallet/x'\"; // import('@shared/y')")).toEqual([]);
    });

    it('a module imports only the SDK and its own files, never dynamically', () => {
        expect(mod("import type { Found } from 'lotus-site-sdk';\nimport { twitter } from './twitter';\nexport const x = (): Found[] => []; export const y = () => twitter.id;")).toEqual([]);
        expect(mod("import { a } from '../core/x';").join()).toMatch(/imports \.\.\/core\/x/);
        expect(mod("import fs from 'node:fs';").join()).toMatch(/imports node:fs/);
        expect(mod("import _ from 'lodash';").join()).toMatch(/imports lodash/);
        expect(mod("const m = await import('./other');").join()).toMatch(/code loading/);
    });

    it('the SDK imports only its own files', () => {
        expect(lintSource('sdk/index.ts', "export { jsonAttribute } from './attributes';")).toEqual([]);
        expect(lintSource('sdk/index.ts', "import { a } from '../src/modules';").map((p) => p.message).join()).toMatch(/only its own files/);
    });

    // Declared, so that the lint can only refuse what an example is about.
    const DECLARED = "import { el, doc, frame, root, list, m, o, k, f, u } from './other';\n";
    const about = (code: string, name: string) => mod(DECLARED + code).filter((x) => x.includes(name));

    it('names of the network, storage, timers, events and the page are refused, however written', () => {
        const bad: Array<[string, string]> = [
            ['fetch(u)', 'fetch'], ['new XMLHttpRequest()', 'XMLHttpRequest'], ['new WebSocket(u)', 'WebSocket'], ['navigator.sendBeacon(u)', '.sendBeacon'],
            ['localStorage.getItem(k)', 'localStorage'], ['doc.cookie', '.cookie'], ["doc['cookie']", '.cookie'], ['chrome.runtime.sendMessage(m)', 'chrome'],
            ['browser.storage.local.get()', 'browser'], ['eval(u)', 'eval'], ['new Function(u)', 'Function'], ['setTimeout(f, 1)', 'setTimeout'],
            ['el.addEventListener("click", f)', '.addEventListener'], ['new MutationObserver(f)', 'MutationObserver'], ['el.click()', '.click'], ["el['click']()", '.click'],
            ['el.dispatchEvent(m)', '.dispatchEvent'], ['el.append(o)', '.append'], ["el.setAttribute('a', 'b')", '.setAttribute'], ["el['setAttribute']('a', 'b')", '.setAttribute'],
            ['el.innerHTML = u', '.innerHTML'], ["el['innerHTML'] = u", '.innerHTML'], ['el.textContent = u', '.textContent'], ['el.onclick = f', '.onclick'],
            ['el.style.color = u', '.style'], ['el.classList.add(u)', '.classList'], ['document.querySelector(u)', 'document'], ['window.x', 'window'],
            ["globalThis['fe' + 'tch'](u)", 'a[x]'], ['self.fetch(u)', 'self'], ['doc.defaultView.fetch(u)', '.defaultView'], ['frame.contentWindow.x', '.contentWindow'],
            ['location.assign(u)', 'location'], ['navigator.userAgent', 'navigator'], ['console.log(u)', 'console'], ['Date.now()', 'Date'], ['new Date()', 'Date'],
            ['Math.random()', '.random'], ['el.remove()', '.remove'], ['el.href = u', '.href'], ["o.constructor.constructor('return this')()", '.constructor'],
            ['el[k]()', 'a[x]'], ['Reflect.get(o, k)', 'Reflect'], ['doc.location.href', '.location'], ['el.ownerDocument.cookie', '.cookie'],
        ];
        for (const [code, name] of bad) expect(about(`export const r = () => ${code};`, name).length, code).toBeGreaterThan(0);
    });

    it('reading is fine; strings and comments are not code', () => {
        expect(
            mod(
                "import type { Page, PageElement } from 'lotus-site-sdk';\n" +
                    'export const all = (page: Page, el: PageElement, o: { a: string }, m: string[]) => {\n' +
                    '    const a = el.getAttribute("href") ?? ""; const b = el.closest("article"); const c = el === b; const d = page.querySelectorAll("a");\n' +
                    '    const g = { ...o, a }; const h = el.parentElement; const i = new URL(a, "https://x.com");\n' +
                    '    const j = m[1]; const l = { fetch: 1, click: 2 }; const n = "fetch(u); document.cookie";\n' +
                    '    return { c, d, g, h, i, j, l, n };\n};',
            ),
        ).toEqual([]);
        expect(mod('// never fetch(), never localStorage, never document.cookie\n/* el.click() */\nconst x = 1;')).toEqual([]);
        expect(about('export const t = `${o.b} · post ${u}`; fetch(u);', 'fetch')).toHaveLength(1);
        expect(about('export const t = `x ${fetch(u)} y`;', 'fetch')).toHaveLength(1);
    });

    it('destructuring reads members: checked too, and its computed keys must be literals', () => {
        const bad: Array<[string, string]> = [
            ['const { cookie } = doc;', '.cookie'], ['const { cookie: c } = doc;', '.cookie'], ["const { ['cookie']: c } = doc;", '.cookie'], ['const { [k]: c } = doc;', 'literal'],
            ['let c; ({ cookie: c } = doc);', '.cookie'], ['let cookie; ({ cookie } = doc);', '.cookie'], ['let c; ({ [k]: c } = doc);', 'literal'], ['function g({ click }) { return click; }', '.click'],
            ['const { ownerDocument: { cookie } } = el;', '.cookie'], ['for (const { cookie } of list) {}', '.cookie'], ['let c; [{ cookie: c }] = list;', '.cookie'], ['const { defaultView: w } = doc;', '.defaultView'],
        ];
        for (const [code, name] of bad) expect(about(code, name).length, code).toBeGreaterThan(0);
        expect(mod("export const r = (u: string, o: { kind: string; handle: string }, list: string[]) => {\n const [host, postId] = u.split('/'); const { kind, handle } = o; const { length } = list; return [host, postId, kind, handle, length]; };")).toEqual([]);
    });

    it('a computed member (a[x], x not a literal) is refused, read, write or call, whatever wraps x', () => {
        const bad = ['doc[k]', 'doc[k] = 1', 'doc[k]()', 'doc[(k)]', "doc[k as 'x']", 'doc[k!]', 'doc[<string>k]', "el['cl' + 'ick']()", 'el[`${k}`]', 'el?.[k]'];
        for (const b of bad) expect(about(`export const r = () => ${b};`, 'a[x]').length, b).toBeGreaterThan(0);
        // A literal, however wrapped, is read as that member.
        expect(about("export const r = () => doc[('cookie')];", '.cookie')).toHaveLength(1);
        expect(about("export const r = () => doc['cookie' as string];", '.cookie')).toHaveLength(1);
        expect(mod('export const r = (m: string[]) => m[1] + m[2];')).toEqual([]);
    });

    it('top and parent are the page too, unless they are variables of the module', () => {
        expect(about('export const r = () => top.location;', 'top').length).toBeGreaterThan(0);
        expect(about('export const r = () => parent.postMessage(1, "*");', 'parent').length).toBeGreaterThan(0);
        expect(mod('export const r = (top: number, parent: number) => top + parent;')).toEqual([]);
    });
});
