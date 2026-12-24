// SPDX-License-Identifier: MIT
// The playground: a saved page in a frame, a module run on it, and a mark
// where each button would go. No wallet, no network, no signing: the page
// runs no script of its own (sandboxed frame) and loads nothing (the
// playground's Content-Security-Policy, which the frame inherits).
import type { Found, SiteModule } from 'lotus-site-sdk';
import { MODULES } from '../src/modules';
import { checkIncremental, checkModule, checkScan, keyOf, networkNotice } from '../harness/check';
import { cssEscape } from '../harness/css-escape';

interface Expected {
    found: Array<{ kind: string; key: string; place: string; anchor?: string }>;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Every saved page of test/fixtures, by "<module id>/<file>.html", with its .expected.json (scripts/build-playground.mjs). */
const SAVED = JSON.parse($('saved').textContent || '{}') as Record<string, { html: string; expected: unknown | null }>;
const pageSel = $<HTMLSelectElement>('page');
const modSel = $<HTMLSelectElement>('module');
const urlIn = $<HTMLInputElement>('url');
const fileIn = $<HTMLInputElement>('file');
const frame = $<HTMLIFrameElement>('frame');
const results = $<HTMLTableSectionElement>('results');
const notes = $<HTMLUListElement>('notes');
const count = $<HTMLSpanElement>('count');

const g = globalThis as unknown as { CSS?: { escape?: (s: string) => string } };
if (g.CSS && typeof g.CSS.escape !== 'function') g.CSS.escape = cssEscape;

let html = '';
let expected: Expected | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
}

function fixtureUrl(src: string): string {
    const m = /<meta\s+name="lotus-fixture-url"\s+content="([^"]+)"/i.exec(src);
    return m ? m[1] : '';
}

function moduleFor(url: string, hint?: string): SiteModule | undefined {
    if (hint) {
        const m = MODULES.find((x) => x.id === hint);
        if (m) return m;
    }
    try {
        const u = new URL(url);
        return MODULES.find((m) => m.matches.some((p) => {
            const r = /^https:\/\/(\*\.)?([^/]+)\//.exec(p);
            return !!r && (r[1] ? u.hostname === r[2] || u.hostname.endsWith('.' + r[2]) : u.hostname === r[2]);
        }));
    } catch {
        return undefined;
    }
}

function note(text: string, cls: 'bad' | 'good' | 'info'): void {
    notes.append(el('li', text, cls));
}

/** The playground's mark for one item, where the extension would put its button. */
function mark(doc: Document, f: Found, n: number): HTMLElement {
    const m = doc.createElement('span');
    m.setAttribute('data-lotus-playground', String(n));
    m.textContent = `▲▼ ${n}`;
    m.title = `${f.kind} ${keyOf(f)} (${f.place})`;
    m.style.cssText =
        'all:initial;display:inline-block;margin:0 4px;padding:1px 6px;border:2px solid #111;border-radius:10px;background:#ffd400;color:#111;font:bold 12px/16px system-ui,sans-serif;vertical-align:middle;';
    if (f.place === 'append') f.anchor.append(m);
    else if (f.place === 'prepend') f.anchor.prepend(m);
    else f.anchor.after(m);
    (f.container as HTMLElement).style.outline = '2px dashed #d08000';
    return m;
}

function run(): void {
    results.replaceChildren();
    notes.replaceChildren();
    count.textContent = '';
    const doc = frame.contentDocument;
    if (!doc) {
        note('The frame cannot be read (open the playground from a file or a local server).', 'bad');
        return;
    }
    const mod = MODULES.find((m) => m.id === modSel.value);
    if (!mod) return;
    let url: URL;
    try {
        url = new URL(urlIn.value);
    } catch {
        note('The page address is not a URL.', 'bad');
        return;
    }
    for (const p of checkModule(mod)) note(`module: ${p}`, 'bad');
    const notice = networkNotice(mod);
    if (notice) note(notice, 'info');
    let found: Found[] = [];
    try {
        found = mod.scan(doc, url);
    } catch (e) {
        note(`scan threw: ${(e as Error).message}`, 'bad');
        return;
    }
    const problems = [...checkScan(mod, found, doc), ...checkIncremental(mod, doc, url, found)];
    for (const p of problems) note(p, 'bad');
    if (expected) {
        const want = expected.found.map((w) => `${w.kind} ${w.key} ${w.place}`).join('\n');
        const got = found.map((f) => `${f.kind} ${keyOf(f)} ${f.place}`).join('\n');
        if (want === got) note('Same items as the saved .expected.json.', 'good');
        else note(`Not the saved .expected.json:\nexpected\n${want || '(nothing)'}\nfound\n${got || '(nothing)'}`, 'bad');
    }
    if (!problems.length && !checkModule(mod).length) note('No rule broken.', 'good');
    count.textContent = `${found.length} item(s)`;
    found.forEach((f, i) => {
        const n = i + 1;
        const m = mark(doc, f, n);
        const tr = el('tr');
        tr.append(el('td', String(n)), el('td', f.kind), el('td', keyOf(f), 'key'), el('td', f.place), el('td', f.label));
        tr.tabIndex = 0;
        const show = () => {
            m.scrollIntoView({ block: 'center' });
            m.animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 600 });
        };
        tr.addEventListener('click', show);
        tr.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') show();
        });
        results.append(tr);
    });
}

function load(src: string, url: string, moduleHint?: string, exp: Expected | null = null): void {
    html = src;
    expected = exp;
    urlIn.value = url;
    const mod = moduleFor(url, moduleHint);
    if (mod) modSel.value = mod.id;
    frame.srcdoc = html;
}

frame.addEventListener('load', () => {
    if (html) run();
});

for (const m of MODULES) {
    const o = el('option', `${m.label} (${m.id})`);
    o.value = m.id;
    modSel.append(o);
}
const groups = new Map<string, HTMLOptGroupElement>();
for (const name of Object.keys(SAVED).sort()) {
    const id = name.split('/')[0];
    let gr = groups.get(id);
    if (!gr) {
        gr = document.createElement('optgroup');
        gr.label = id;
        groups.set(id, gr);
        pageSel.append(gr);
    }
    const o = el('option', name.slice(id.length + 1));
    o.value = name;
    gr.append(o);
}

pageSel.addEventListener('change', () => {
    const s = SAVED[pageSel.value];
    if (s) load(s.html, fixtureUrl(s.html), pageSel.value.split('/')[0], s.expected as Expected | null);
});
modSel.addEventListener('change', () => {
    if (html) frame.srcdoc = html;
});
$<HTMLButtonElement>('scan').addEventListener('click', () => {
    if (html) frame.srcdoc = html;
});
fileIn.addEventListener('change', () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    f.text().then((src) => load(src, fixtureUrl(src) || urlIn.value || 'https://', undefined, null));
});

if (pageSel.options.length) {
    pageSel.selectedIndex = 0;
    pageSel.dispatchEvent(new Event('change'));
}
