// SPDX-License-Identifier: MIT
// A small driver for a real Chrome (DevTools protocol over a pipe, no
// dependency): start it with an empty profile, load an unpacked extension,
// open pages, click like a user.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The Chrome to run: CHROME, or the usual names. */
export function chromePath() {
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'];
    const places = [
        process.env.CHROME,
        ...(process.env.PATH ?? '').split(path.delimiter).flatMap((d) => names.map((n) => path.join(d, n))),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ];
    return places.find((p) => p && fs.existsSync(p)) ?? null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The two limits, both far above what a busy machine needs: they only end a
 * wait for something that never comes. A test waits for the thing itself and
 * goes on as soon as it is there.
 */
export const START_MS = 300_000; // the browser itself
export const STEP_MS = 180_000; // one step of a test
const NOTE_MS = 30_000;

/** Wait until `f` gives something, or fail after `ms`. `steps`: what has happened so far, for the message, one line each. */
export async function until(what, f, { ms = STEP_MS, steps } = {}) {
    const start = Date.now();
    let note = start + NOTE_MS;
    const since = () => `${Math.round((Date.now() - start) / 1000)} s`;
    for (;;) {
        const v = await f();
        if (v) return v;
        if (Date.now() - start > ms) throw new Error(`not seen in ${since()}: ${what}${steps ? `\n${await steps()}` : ''}`);
        if (Date.now() > note) {
            console.log(`      waiting for ${what}, ${since()}`);
            note += NOTE_MS;
        }
        await sleep(100);
    }
}

/** What the start of a browser gives, or an error when the browser stops, or does not start. */
export function started(name, exited, start) {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${name} did not start in ${START_MS / 1000} s`)), START_MS); });
    const gone = exited.then((code) => { throw new Error(`${name} stopped while it was starting (exit ${code})`); });
    return Promise.race([start, gone, late]).finally(() => clearTimeout(timer));
}

export class Chrome {
    static async start(exe, args = []) {
        const c = new Chrome();
        c.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-dev-chrome-'));
        // "Developer mode" on, as for anybody who loads an unpacked extension: without it Chrome disables one that reloads itself.
        fs.mkdirSync(path.join(c.profile, 'Default'));
        fs.writeFileSync(path.join(c.profile, 'Default/Preferences'), JSON.stringify({ extensions: { ui: { developer_mode: true } } }));
        c.proc = spawn(exe, [
            ...(process.env.LOTUS_HEADED ? [] : ['--headless=new']), '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${c.profile}`, '--no-first-run', '--no-default-browser-check',
            '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1200,900', '--lang=en-US', ...args, 'about:blank',
        ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
        c.exited = new Promise((r) => c.proc.once('exit', r));
        process.once('exit', () => c.proc.kill()); // (also when this script fails)
        c.seq = 0;
        c.waiting = new Map();
        c.listeners = new Set();
        let rest = '';
        c.proc.stdio[4].on('data', (d) => {
            const parts = (rest + d).split('\0');
            rest = parts.pop();
            for (const p of parts) c.receive(JSON.parse(p));
        });
        c.proc.stdio[3].on('error', () => {});
        c.version = (await started('Chrome', c.exited, c.send('Browser.getVersion'))).product.replace(/^.*\//, '');
        return c;
    }

    receive(m) {
        if (m.id) {
            const w = this.waiting.get(m.id);
            this.waiting.delete(m.id);
            if (m.error) w?.no(new Error(`${w.method}: ${m.error.message}`));
            else w?.ok(m.result);
        } else for (const f of this.listeners) f(m);
    }

    send(method, params = {}, sessionId) {
        const id = ++this.seq;
        return new Promise((ok, no) => {
            this.waiting.set(id, { ok, no, method });
            this.proc.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
        });
    }

    async loadExtension(dir) {
        return (await this.send('Extensions.loadUnpacked', { path: dir })).id;
    }

    /** A session on a target (a page, or the extension's service worker). */
    async attach(targetId) {
        const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
        const send = (method, params) => this.send(method, params, sessionId);
        const on = (method, f) => this.listeners.add((m) => m.sessionId === sessionId && m.method === method && f(m.params));
        return { sessionId, send, on };
    }

    /** Answer the requests of a session with `reply(url, request)` ({status, type, headers, body}); the extension's own files pass, others fail. */
    async intercept(session, reply) {
        session.on('Fetch.requestPaused', ({ requestId, request }) => {
            if (request.url.startsWith('chrome-extension://')) return void session.send('Fetch.continueRequest', { requestId }).catch(() => {});
            const r = reply(request.url, request);
            if (r === 'never') return;
            if (!r) return void session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
            const responseHeaders = [{ name: 'content-type', value: r.type ?? 'text/html; charset=utf-8' }, ...(r.headers ?? [])];
            session.send('Fetch.fulfillRequest', { requestId, responseCode: r.status ?? 200, responseHeaders, body: Buffer.from(r.body).toString('base64') }).catch(() => {});
        });
        await session.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    }

    async newPage() {
        const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
        const s = await this.attach(targetId);
        const page = new Page(this, s, targetId);
        await s.send('Page.enable');
        await s.send('DOM.enable');
        await s.send('Runtime.enable');
        return page;
    }

    async close() {
        await this.send('Browser.close').catch(() => {});
        await Promise.race([this.exited, sleep(5000)]);
        this.proc.kill();
        fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

class Page {
    constructor(chrome, session, targetId) {
        Object.assign(this, { chrome, session, targetId });
        this.console = [];
        session.on('Runtime.consoleAPICalled', (m) => this.console.push(m.args.map((a) => a.value ?? a.description ?? '').join(' ')));
    }

    async goto(url) {
        const r = await this.session.send('Page.navigate', { url });
        if (r.errorText) throw new Error(`${url}: ${r.errorText}`);
        await until('the page to be loaded', async () => (await this.eval('document.readyState')) === 'complete');
    }

    /** Evaluate in the page's own world. */
    async eval(expression) {
        const r = await this.session.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
    }

    /** The document with its closed shadow roots, as DevTools sees it, walked. */
    async nodes() {
        const { root } = await this.session.send('DOM.getDocument', { depth: -1, pierce: true });
        const out = [];
        const walk = (n, up) => {
            const attrs = {};
            for (let i = 0; i < (n.attributes?.length ?? 0); i += 2) attrs[n.attributes[i]] = n.attributes[i + 1];
            const me = { id: n.nodeId, name: n.nodeName.toLowerCase(), value: n.nodeValue, attrs, up, children: [] };
            out.push(me);
            up?.children.push(me);
            for (const c of [...(n.shadowRoots ?? []), ...(n.children ?? [])]) walk(c, me);
        };
        walk(root, null);
        return out;
    }

    /** A real mouse click on a node, scrolled into view. */
    async click(node, button = 'left') {
        await this.session.send('DOM.scrollIntoViewIfNeeded', { nodeId: node.id });
        const { model } = await this.session.send('DOM.getBoxModel', { nodeId: node.id });
        const [x, y] = [(model.border[0] + model.border[4]) / 2, (model.border[1] + model.border[5]) / 2];
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.session.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : button, clickCount: 1 });
    }

    async screenshot(file) {
        const { data } = await this.session.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
    }
}

export function textOf(node) {
    if (node.name === '#text') return node.value;
    if (node.name === 'style') return '';
    const sep = ['dt', 'dd', 'div', 'li'].includes(node.name) ? '\n' : '';
    return sep + node.children.map(textOf).join('');
}

/** The vote buttons on the page: [{key, up, down, counts}]. */
export function buttons(nodes) {
    return nodes.filter((n) => 'data-lotus-rank' in n.attrs).map((host) => {
        const inside = nodes.filter((n) => { for (let u = n.up; u; u = u.up) if (u === host) return true; return false; });
        const [up, down] = ['up', 'down'].map((c) => inside.find((n) => n.name === 'button' && (n.attrs.class ?? '').split(' ').includes(c)));
        return { host, key: host.attrs['data-lotus-rank'], up, down, counts: [up, down].map((b) => textOf(b)), title: up.attrs.title };
    });
}

export function byClass(nodes, name) {
    return nodes.find((n) => (n.attrs.class ?? '').split(' ').includes(name));
}
