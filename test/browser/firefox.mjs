// SPDX-License-Identifier: MIT
// The same small driver for a real Firefox (WebDriver BiDi, which Firefox
// speaks itself, over the WebSocket of Node.js 22): start it with an empty
// profile, load the unpacked extension as a temporary add-on, open pages,
// click like a user.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { START_MS, sleep, started, until } from './chrome.mjs';

/** The Firefox to run: FIREFOX, or the usual names. */
export function firefoxPath() {
    const names = ['firefox', 'firefox-esr'];
    const places = [
        process.env.FIREFOX,
        ...(process.env.PATH ?? '').split(path.delimiter).flatMap((d) => names.map((n) => path.join(d, n))),
        '/Applications/Firefox.app/Contents/MacOS/firefox',
        'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    ];
    return places.find((p) => p && fs.existsSync(p)) ?? null;
}

/** Ubuntu's own Firefox is a snap, which cannot open a profile or an extension in the system's temporary folder. What to do then, or null. */
export function snapProblem(exe) {
    let snap = exe.startsWith('/snap/');
    if (!snap) {
        const start = fs.readFileSync(exe).subarray(0, 4096).toString('latin1');
        snap = start.startsWith('#!') && /\/snap\//.test(start);
    }
    return snap ? `${exe} is Ubuntu's snap of Firefox, which cannot open the folders of this test. Download Firefox from https://www.mozilla.org/firefox/ , unpack it, and set FIREFOX to its "firefox" file` : null;
}

export class Firefox {
    static async start(exe, { prefs = {} } = {}) {
        const f = new Firefox();
        f.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-dev-firefox-'));
        const all = { 'browser.shell.checkDefaultBrowser': false, 'datareporting.policy.dataSubmissionEnabled': false, 'app.update.enabled': false, 'intl.accept_languages': 'en-US', ...prefs };
        fs.writeFileSync(path.join(f.profile, 'user.js'), Object.entries(all).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));
        f.proc = spawn(exe, [...(process.env.LOTUS_HEADED ? [] : ['--headless']), '--no-remote', '--profile', f.profile, '--remote-debugging-port=0', '--width=1200', '--height=900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
        f.exited = new Promise((r) => f.proc.once('exit', r));
        process.once('exit', () => f.proc.kill()); // (also when this script fails)
        f.log = '';
        f.proc.stderr.on('data', (d) => { f.log = (f.log + d).slice(-20000); });
        const listening = until('Firefox to start', () => f.proc.exitCode !== null || /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(f.log)?.[1], { ms: START_MS });
        const address = await started('Firefox', f.exited, listening).catch((e) => { throw new Error(`${e.message}\n${f.log.trim().split('\n').slice(-5).join('\n')}`); });
        f.seq = 0;
        f.waiting = new Map();
        f.listeners = new Set();
        f.ws = new WebSocket(`${address}/session`);
        f.ws.addEventListener('message', (e) => f.receive(JSON.parse(e.data)));
        await new Promise((ok, no) => {
            f.ws.addEventListener('open', ok);
            f.ws.addEventListener('error', () => no(new Error('no WebDriver BiDi connection')));
        });
        const { capabilities } = await f.send('session.new', { capabilities: {} });
        f.version = capabilities.browserVersion;
        return f;
    }

    receive(m) {
        if (m.type === 'event') {
            for (const l of this.listeners) l(m);
            return;
        }
        const w = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        if (m.type === 'error') w?.no(new Error(`${w.method}: ${m.error}: ${m.message}`));
        else w?.ok(m.result);
    }

    send(method, params = {}) {
        const id = ++this.seq;
        return new Promise((ok, no) => {
            this.waiting.set(id, { ok, no, method });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async loadExtension(dir) {
        return (await this.send('webExtension.install', { extensionData: { type: 'path', path: dir } })).extension;
    }

    async newPage() {
        const { context } = await this.send('browsingContext.create', { type: 'tab' });
        const page = new Page(this, context);
        await this.send('session.subscribe', { events: ['log.entryAdded'], contexts: [context] });
        return page;
    }

    async close() {
        await Promise.race([this.send('browser.close').catch(() => {}), sleep(5000)]);
        await Promise.race([this.exited, sleep(5000)]);
        this.proc.kill();
        fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

class Page {
    constructor(firefox, context) {
        Object.assign(this, { firefox, context });
        this.console = [];
        firefox.listeners.add((m) => m.method === 'log.entryAdded' && m.params.source.context === context && this.console.push(m.params.text ?? ''));
    }

    async goto(url) {
        await this.firefox.send('browsingContext.navigate', { context: this.context, url, wait: 'complete' });
    }

    /** Answer the page's requests with `reply(url)` ({status, type, body}); others fail. (The background's requests are not seen here.) */
    async intercept(reply) {
        this.firefox.listeners.add(({ method, params }) => {
            if (method !== 'network.beforeRequestSent' || !params.isBlocked || params.context !== this.context) return;
            const { request, url = request.url } = params.request;
            const r = reply(url);
            if (!r) return void this.firefox.send('network.failRequest', { request }).catch(() => {});
            const headers = [{ name: 'content-type', value: { type: 'string', value: r.type ?? 'text/html; charset=utf-8' } }];
            this.firefox.send('network.provideResponse', { request, statusCode: r.status ?? 200, reasonPhrase: 'OK', headers, body: { type: 'base64', value: Buffer.from(r.body).toString('base64') } }).catch(() => {});
        });
        await this.firefox.send('session.subscribe', { events: ['network.beforeRequestSent'], contexts: [this.context] });
        await this.firefox.send('network.addIntercept', { phases: ['beforeRequestSent'], contexts: [this.context] });
    }

    async evaluate(expression, options) {
        const r = await this.firefox.send('script.evaluate', { expression, target: { context: this.context }, awaitPromise: true, ...options });
        if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
        return r.result;
    }

    /** Evaluate in the page's own world. */
    async eval(expression) {
        const r = await this.evaluate(`Promise.resolve(${expression}).then((v) => JSON.stringify(v))`);
        return r.type === 'string' ? JSON.parse(r.value) : undefined;
    }

    /** The document with its closed shadow roots, walked. */
    async nodes() {
        const root = await this.evaluate('document.documentElement', { serializationOptions: { maxDomDepth: null, includeShadowTree: 'all' } });
        const out = [];
        const walk = (n, up) => {
            const v = n.value ?? {};
            const name = v.localName ?? (v.nodeType === 3 ? '#text' : '#other');
            const me = { id: n.sharedId, name, value: v.nodeValue, attrs: v.attributes ?? {}, up, children: [] };
            out.push(me);
            up?.children.push(me);
            for (const c of [...(v.shadowRoot ? [v.shadowRoot] : []), ...(v.children ?? [])]) walk(c, me);
        };
        walk(root, null);
        return out;
    }

    /** A real mouse click on a node, scrolled into view. */
    async click(node, button = 'left') {
        const element = { sharedId: node.id };
        await this.firefox.send('script.callFunction', { functionDeclaration: '(e) => e.scrollIntoView({ block: "center" })', arguments: [element], target: { context: this.context }, awaitPromise: false });
        const b = { left: 0, right: 2 }[button];
        await this.firefox.send('input.performActions', {
            context: this.context,
            actions: [{ type: 'pointer', id: 'mouse', actions: [{ type: 'pointerMove', x: 0, y: 0, origin: { type: 'element', element } }, { type: 'pointerDown', button: b }, { type: 'pointerUp', button: b }] }],
        });
    }

    async screenshot(file) {
        const { data } = await this.firefox.send('browsingContext.captureScreenshot', { context: this.context });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
    }
}
