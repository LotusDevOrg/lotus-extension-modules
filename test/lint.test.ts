// SPDX-License-Identifier: MIT
// The source rules (scripts/lint.mjs, on the syntax tree) on small examples,
// including ways to hide an import or a forbidden API from a text scan.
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

    it('no import of the wallet core, anywhere, in any form', () => {
        for (const rel of ['src/modules/a.ts', 'sdk/a.ts', 'test/a.test.ts', 'harness/a.ts', 'playground/a.ts', 'scripts/a.mjs']) {
            expect(other("import { x } from '@wallet/lib/example';", rel).join(), rel).toMatch(/wallet core/);
            expect(other("export * from '@shared/example/example.js';", rel).join(), rel).toMatch(/wallet core/);
            expect(other("const m = await import('@wallet/x');", rel).join(), rel).toMatch(/wallet core/);
        }
        expect(other("import x = require('@wallet/x');").join()).toMatch(/wallet core/);
        expect(other("type T = import('@shared/example/example.js').ExampleType;").join()).toMatch(/wallet core/);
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
        expect(mod("import type { Found } from 'lotus-site-sdk';\nimport { a } from './other';")).toEqual([]);
        expect(mod("import { a } from '../core/x';").join()).toMatch(/imports \.\.\/core\/x/);
        expect(mod("import fs from 'node:fs';").join()).toMatch(/imports node:fs/);
        expect(mod("import _ from 'lodash';").join()).toMatch(/imports lodash/);
        expect(mod("const m = await import('./other');").join()).toMatch(/code loading/);
    });

    it('the SDK imports only its own files', () => {
        expect(lintSource('sdk/index.ts', "export { a } from './wikipedia';")).toEqual([]);
        expect(lintSource('sdk/index.ts', "import { a } from '../src/modules';").map((p) => p.message).join()).toMatch(/only its own files/);
    });

    it('a module uses none of the forbidden APIs, however written', () => {
        const bad = [
            'fetch(url)', 'new XMLHttpRequest()', 'new WebSocket(u)', 'navigator.sendBeacon(u)', 'localStorage.getItem(k)', 'd.cookie', "d['cookie']",
            'chrome.runtime.sendMessage(m)', 'browser.storage.local.get()', 'eval(s)', 'new Function(s)', 'setTimeout(f, 1)', 'el.addEventListener("click", f)',
            'new MutationObserver(f)', 'el.click()', "el['click']()", 'el.dispatchEvent(e)', 'el.append(b)', 'el.setAttribute("a", "b")', "el['setAttribute']('a', 'b')",
            'el.innerHTML = s', "el['innerHTML'] = s", 'el.textContent = s', 'el.onclick = f', 'el.style.color = c', 'el.classList.add(c)', 'document.querySelector(s)',
            'window.x', "globalThis['fe' + 'tch'](u)", 'self.fetch(u)', 'doc.defaultView.fetch(u)', 'frame.contentWindow.x', 'location.assign(u)', 'navigator.userAgent',
            'console.log(x)', 'Date.now()', 'new Date()', 'Math.random()', 'el.remove()', 'a.href = u', "x.constructor.constructor('return this')()",
            'el[k]()', 'Reflect.get(o, k)', 'doc.location.href', 'el.ownerDocument.cookie',
        ];
        for (const b of bad) expect(mod(`export const r = () => ${b};`).length, b).toBeGreaterThan(0);
    });

    it('reading is fine; strings and comments are not code', () => {
        expect(
            mod(
                'const a = el.getAttribute("href"); const b = el.closest("article"); const c = el.id === "x"; const d = root.querySelectorAll(s);\n' +
                    'const e = (root as Node).ownerDocument; const f = Object.assign({}, a); const g = el.parentElement; const h = new URL(a, "https://x.com");\n' +
                    'const i = CSS.escape(a); const j = m[1]; const k = { fetch: 1, click: 2 }; const l = "fetch(u); document.cookie";',
            ),
        ).toEqual([]);
        expect(mod('// never fetch(), never localStorage, never document.cookie\n/* el.click() */\nconst x = 1;')).toEqual([]);
        expect(mod('const t = `${a.b} · post ${c}`; fetch(u);').join()).toMatch(/fetch/);
        expect(mod('const t = `x ${fetch(u)} y`;').join()).toMatch(/fetch/);
    });

    it('destructuring reads members: checked too, and its computed keys must be literals', () => {
        const bad = [
            'const { cookie } = doc;', 'const { cookie: c } = doc;', "const { ['cookie']: c } = doc;", 'const { [k]: c } = doc;',
            'let c; ({ cookie: c } = doc);', 'let cookie; ({ cookie } = doc);', 'let c; ({ [k]: c } = doc);', 'function f({ click }) { return click; }',
            'const { ownerDocument: { cookie } } = el;', 'for (const { cookie } of docs) {}', 'let c; [{ cookie: c }] = docs;', 'const { defaultView: w } = doc;',
        ];
        for (const b of bad) expect(mod(b).length, b).toBeGreaterThan(0);
        expect(mod("const [handle, id] = key.split('/'); const { kind, target } = f; const { length } = list;")).toEqual([]);
    });

    it('a computed member (a[x], x not a literal) is refused, read, write or call, whatever wraps x', () => {
        const bad = ['doc[k]', 'doc[k] = 1', 'doc[k]()', 'doc[(k)]', "doc[k as 'x']", 'doc[k!]', 'doc[<string>k]', "el['cl' + 'ick']()", 'el[`${a}`]', 'el?.[k]'];
        for (const b of bad) expect(mod(`export const r = () => ${b};`).length, b).toBeGreaterThan(0);
        // A literal, however wrapped, is read as that member.
        expect(mod("export const r = () => doc[('cookie')];").join()).toMatch(/cookie/);
        expect(mod("export const r = () => doc['cookie' as string];").join()).toMatch(/cookie/);
        expect(mod('export const r = (m: string[]) => m[1] + m[2];')).toEqual([]);
    });

    it('top and parent are the page too', () => {
        expect(mod('export const r = () => top.location;').join()).toMatch(/top/);
        expect(mod('export const r = () => parent.postMessage(1, "*");').join()).toMatch(/parent/);
    });
});
