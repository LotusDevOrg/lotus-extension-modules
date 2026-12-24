// SPDX-License-Identifier: MIT
// Saved pages for the tests (Node + jsdom): load one, run a module on it
// with every network, storage and timer API made to throw, and say whether
// the module changed the page.
//
// A fixture is test/fixtures/<module id>/<name>.html with
//   <meta name="lotus-fixture-url" content="https://...">   (the page's address)
// and its expected result in <name>.expected.json beside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Found, SiteModule } from 'lotus-site-sdk';

export const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test/fixtures');

export interface Fixture {
    /** test/fixtures/<id>/<name>.html, relative to the repository root. */
    rel: string;
    file: string;
    html: string;
    doc: Document;
    url: URL;
}

export interface ExpectedItem {
    kind: Found['kind'];
    key: string;
    place: Found['place'];
    /** A selector the anchor must match (optional). */
    anchor?: string;
}

export interface Expected {
    found: ExpectedItem[];
}

/** The fixture files of a module, sorted. */
export function fixtureFiles(moduleId: string): string[] {
    const dir = path.join(FIXTURES, moduleId);
    if (!fs.existsSync(dir)) return [];
    return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.html'))
        .sort()
        .map((f) => path.join(dir, f));
}

/** The address a fixture is of. */
export function fixtureUrl(html: string): URL | null {
    const m = /<meta\s+name="lotus-fixture-url"\s+content="([^"]+)"/i.exec(html);
    if (!m) return null;
    try {
        return new URL(m[1]);
    } catch {
        return null;
    }
}

/** Parse a saved page in the test window (DOMParser: no script of the page runs). */
export function loadFixture(file: string): Fixture {
    const html = fs.readFileSync(file, 'utf8');
    const url = fixtureUrl(html);
    if (!url) throw new Error(`${file}: no <meta name="lotus-fixture-url" content="https://...">`);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return { rel: path.relative(path.resolve(FIXTURES, '../..'), file), file, html, doc, url };
}

export function expectedFile(file: string): string {
    return file.replace(/\.html$/, '.expected.json');
}

export function readExpected(file: string): Expected | null {
    const f = expectedFile(file);
    if (!fs.existsSync(f)) return null;
    return JSON.parse(fs.readFileSync(f, 'utf8')) as Expected;
}

// ── a module must only read ─────────────────────────────────────────────

/** Names a module must not touch while it scans (globals, and members of DOM prototypes). */
const GLOBALS = [
    'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'BroadcastChannel',
    'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'open', 'postMessage',
    'setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'chrome', 'browser',
];
const MEMBERS: Array<[string, string]> = [
    ['Document', 'cookie'],
    ['Document', 'write'],
    ['Navigator', 'sendBeacon'],
    ['HTMLElement', 'click'],
    ['HTMLElement', 'focus'],
    ['HTMLFormElement', 'submit'],
    ['EventTarget', 'dispatchEvent'],
    ['Element', 'scrollIntoView'],
];

interface Saved {
    owner: object;
    name: string;
    desc: PropertyDescriptor | undefined;
}

function ownerOf(obj: object, name: string): object | null {
    for (let o: object | null = obj; o; o = Object.getPrototypeOf(o)) if (Object.prototype.hasOwnProperty.call(o, name)) return o;
    return null;
}

function trap(obj: object, name: string, used: string[], saved: Saved[]): void {
    const owner = ownerOf(obj, name) || obj;
    if (saved.some((s) => s.owner === owner && s.name === name)) return;
    const desc = Object.getOwnPropertyDescriptor(owner, name);
    if (desc && desc.configurable === false) return;
    saved.push({ owner, name, desc });
    const fail = () => {
        used.push(name);
        throw new Error(`a site module must not use ${name}`);
    };
    Object.defineProperty(owner, name, { configurable: true, enumerable: false, get: fail, set: fail });
}

/**
 * Run `fn` (a scan) with the forbidden APIs made to throw, and watch the
 * page: `used` lists the APIs it reached for, `changed` whether the page's
 * DOM changed. The result (or the error) is returned, never thrown.
 */
export function runPure<T>(doc: Document, fn: () => T): { result?: T; error?: unknown; used: string[]; changed: number } {
    const used: string[] = [];
    const saved: Saved[] = [];
    const win = globalThis as unknown as Record<string, unknown>;
    const scopes = [globalThis, win.window, doc.defaultView].filter((x, i, a) => x && a.indexOf(x) === i) as object[];
    const watch = new MutationObserver(() => {});
    watch.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
    let result: T | undefined;
    let error: unknown;
    try {
        for (const s of scopes) for (const g of GLOBALS) trap(s, g, used, saved);
        for (const [cls, m] of MEMBERS) {
            const C = win[cls] as { prototype?: object } | undefined;
            if (C && C.prototype) trap(C.prototype, m, used, saved);
        }
        result = fn();
    } catch (e) {
        error = e;
    } finally {
        for (const s of saved.reverse()) {
            if (s.desc) Object.defineProperty(s.owner, s.name, s.desc);
            else delete (s.owner as Record<string, unknown>)[s.name];
        }
    }
    const changed = watch.takeRecords().length;
    watch.disconnect();
    return { result, error, used, changed };
}

/** Does a manifest match pattern cover this address? (https://<host>/<path>, "*." hosts, "*" in paths.) */
export function patternMatches(pattern: string, url: URL): boolean {
    const m = /^(https):\/\/(\*|\*\.[^/]+|[^/*]+)(\/.*)$/.exec(pattern);
    if (!m) return false;
    if (url.protocol !== m[1] + ':') return false;
    const host = m[2];
    if (host.startsWith('*.')) {
        const base = host.slice(2);
        if (url.hostname !== base && !url.hostname.endsWith('.' + base)) return false;
    } else if (host !== '*' && url.hostname !== host) return false;
    const re = new RegExp('^' + m[3].split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
    return re.test(url.pathname + url.search);
}

export function moduleCovers(mod: SiteModule, url: URL): boolean {
    return mod.matches.some((p) => patternMatches(p, url));
}
