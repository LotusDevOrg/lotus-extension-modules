// SPDX-License-Identifier: MIT
// The content script of the developer extension: the module being
// developed, the extension's real button runtime (./runtime), and answers
// to the runtime's messages that simulate a vote instead of making one.
import type { SiteModule } from 'lotus-site-sdk';
import { isNewNetwork, newNetworkNotice } from '../harness/networks.mjs';
import { buttonModule, type Shown } from './adapter';
import { api } from './api';
import { itemNow, linkFromIds } from './item';
import { networkOf } from './networks';
import { PANEL_TAG, Panel, type Row, type VoteView } from './panel';
import { ContentRuntime, HOST_ATTR } from './runtime/content/runtime';
import { keyOf, scoreText, viewOf, type Score, type Target } from './scores';
import { voteScript, type VoteScript } from './script';

// The module comes before this script, as a script of its own (module.js, built by scripts/module-script.mjs).
const mod = (globalThis as { __LOTUS_DEV_MODULE__?: SiteModule }).__LOTUS_DEV_MODULE__ as SiteModule;
if (!mod) throw new Error('[Lotus developer extension] The module stopped when it was loaded: the message above says where.');

/** What the node reads in a script (POST social/decode). */
type Decoded = Record<string, unknown>;

// When the extension is loaded again, Firefox stops the script of the old
// build and starts this one in the same page, among buttons that no longer
// answer: they are taken out, and this script draws its own. The page is not
// loaded again for it: any page can hold an element of that name. (Chrome
// leaves the old script running; the timer at the end of this file does it
// there.)
if (document.querySelector(PANEL_TAG)) for (const old of document.querySelectorAll(`${PANEL_TAG}, [${HOST_ATTR}]`)) old.remove();

const panel = new Panel(document);
const page = () => new URL(location.href);
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ── What went wrong, on the badge and in the console ────────────────────
const problems = new Set<string>();
function problem(text: string, e?: unknown): void {
    if (problems.has(text) || problems.size >= 20) return;
    problems.add(text);
    console.warn('[Lotus developer extension]', text, e ?? '');
}

const items = () => document.querySelectorAll(`[${HOST_ATTR}]`).length;
let shown = '';
function status(): void {
    const n = items();
    const now = `${n}|${problems.size}`;
    if (now === shown) return;
    shown = now;
    panel.status(mod.label, n, [...problems]);
}

// ── The module, watched ─────────────────────────────────────────────────
// (What the module says of itself was checked by the build: scripts/module-facts.mjs.)
const notice = newNetworkNotice(mod.platform);
if (notice) problem(notice);

const watched = buttonModule(mod, document, problem);

/** No number for this network yet (adapter.ts): its links are not targets. */
const open = (t: Target): boolean => isNewNetwork(t.platform);

// ── A vote ──────────────────────────────────────────────────────────────
// The button of the last click: the runtime's message names the target, not the element.
let clicked: Element | null = null;
for (const type of ['click', 'contextmenu']) {
    window.addEventListener(type, (e) => {
        const host = e.target instanceof Element ? e.target.closest(`[${HOST_ATTR}]`) : null;
        if (host) clicked = host;
    }, { capture: true });
}

async function simulate(target: Target, direction: 'for' | 'against'): Promise<void> {
    const key = keyOf(target);
    const host = clicked?.getAttribute(HOST_ATTR) === key ? clicked : document.querySelector(`[${HOST_ATTR}="${CSS.escape(key)}"]`);
    const warnings: VoteView['warnings'] = [];

    let found: Shown | null = null;
    if (host) {
        try {
            const now = itemNow(watched, document, page(), host, key);
            if (now.state === 'same') found = now.found;
            else if (now.state === 'changed') {
                warnings.push({ title: 'Wrong item', text: `This button was drawn for ${key}, and the page now shows ${keyOf(now.found.target)} in its place. The site put another item into the same element.` });
            } else warnings.push({ title: 'The module finds no item here now', text: `This button was drawn for ${key}. Since then the page has replaced the item, or removed what the module reads its id from.` });
        } catch (e) {
            warnings.push({ title: 'The module failed on this page', text: say(e) });
        }
    }

    if (open(target)) {
        const rows: Row[] = [
            { name: 'Network', value: target.platform },
            { name: 'Item', value: found?.kind ?? 'item' },
            { name: 'Link', value: panel.link(target.platform === 'entity' ? target.key : target.profile) },
            { name: 'Target', value: 'none yet. The buttons and the link work; what a vote on this link is on needs the rules of this network, and the network a number: ask for them in an issue.' },
            { name: 'Score now', value: 'none: the network is not known yet' },
        ];
        panel.vote({ direction, warnings, rows });
        console.info('[Lotus developer extension] simulated vote', { direction, target: null, link: rows[2].value });
        return;
    }

    const network = target.platform === 'entity' ? undefined : networkOf(target.platform);
    if (network && target.platform !== 'entity' && !network.profile.test(target.profile)) {
        warnings.push({ title: 'Not an id votes on this network use', text: `"${target.profile}" should be ${network.profileIs}.` });
    }
    const own = found?.link ?? '';
    const byIds = linkFromIds(target);
    let script: VoteScript | null = null;
    let score = 'asking the node…';
    let readBack = 'asking the node…';

    const view = (): VoteView => {
        const rows: Row[] = [
            { name: 'Network', value: target.platform === 'entity' ? 'Entities ("Rank Everything")' : `${network?.label ?? target.platform}${network ? ` (number ${network.number})` : ''}` },
            { name: 'Item', value: found ? `${found.kind}: ${found.label}` : target.platform === 'entity' ? 'entity' : target.post ? 'post' : 'profile' },
        ];
        if (target.platform === 'entity') rows.push({ name: 'Key', value: panel.el('code', '', target.key) });
        else {
            rows.push({ name: 'Profile', value: panel.el('code', '', target.profile) });
            if (target.post !== undefined) rows.push({ name: 'Post', value: panel.el('code', '', target.post) });
        }
        if (found?.author) rows.push({ name: 'Author', value: found.author === 'read_from_page' ? "read from the page: the author's own link names the same one" : 'only as the link writes it: the site does not check it' });
        rows.push({ name: 'Link', value: own || byIds ? panel.link(own || byIds) : 'none: the module finds no item here now' });
        if (own && byIds && own !== byIds) rows.push({ name: 'Link by ids', value: panel.link(byIds) });
        rows.push({ name: 'Read by', value: "the extension, from the address of the item's own link and the rules of this network; the module only points at the link" });
        rows.push({ name: 'Score now', value: score });
        if (script) rows.push({ name: 'Script', value: panel.script(script.hex, script.parts) }, { name: 'Read back', value: readBack });
        return { direction, warnings, rows };
    };
    const readBackText = (read: Decoded | null, written: VoteScript): string => {
        if (!read) return 'not checked: the node did not answer';
        const want = [written.profile, target.platform === 'entity' ? '' : (target.post ?? ''), direction === 'for' ? 'positive' : 'negative'];
        const got = [read.profileId, read.postId, read.sentiment].map((x) => String(x ?? ''));
        if (want.join('\n') !== got.join('\n')) warnings.push({ title: 'The node reads another vote', text: `Expected ${want.join(' / ')}, the node reads ${got.join(' / ')}.` });
        return `The node reads this script as: ${String(read.platform)} / ${String(read.profileId)}${read.postId ? ` / ${String(read.postId)}` : ''} / ${String(read.sentiment)}`;
    };

    // "Simulated" is said at once; the node's answers are added when they come.
    const show = panel.vote(view());
    try {
        script = await voteScript(target, direction);
    } catch (e) {
        warnings.push({ title: 'No vote can be written', text: say(e) });
    }
    show(view());
    console.info('[Lotus developer extension] simulated vote', { direction, target, script: script?.hex, link: own || byIds });
    const ask = async (msg: unknown, then: (answer: unknown) => void) => {
        then(await api.runtime.sendMessage(msg).catch(() => null));
        show(view());
    };
    const written = script;
    await Promise.all([
        ask({ t: 'dev:score', target }, (s) => { score = scoreText(s as Score | null, target.platform === 'entity' || !!network); }),
        written && ask({ t: 'dev:decode', script: written.hex }, (r) => { readBack = readBackText(r as Decoded | null, written); }),
    ]);
}

// ── The messages of the button runtime ──────────────────────────────────
let push: (msg: unknown) => void = () => {};

async function send(msg: unknown): Promise<unknown> {
    const m = msg as { t: string; target?: Target; sentiment?: string };
    if (m.t === 'cs:hello') return { enabled: true, quick: false, live: true };
    if (m.t === 'cs:scores') {
        const asked = (msg as { targets?: Target[] }).targets ?? [];
        const read = asked.filter((t) => !open(t));
        const none = Object.fromEntries(asked.filter(open).map((t) => [keyOf(t), viewOf({ state: 'unknown-network' }, Date.now())]));
        const r = read.length ? ((await api.runtime.sendMessage({ ...m, targets: read })) as { scores?: Record<string, unknown> } | null) : { scores: {} };
        return r && { scores: { ...r.scores, ...none } };
    }
    if (m.t === 'cs:vote' && m.target) {
        const target = m.target;
        simulate(target, m.sentiment === 'negative' ? 'against' : 'for').catch((e: unknown) => problem(`the simulated vote failed: ${say(e)}`, e));
        // Not sent: the button goes back to what it was, without waiting for the node.
        setTimeout(() => push({ t: 'cs:vote-state', key: keyOf(target), state: 'cancelled' }), 0);
        return { result: 'opened', reason: 'off' };
    }
    return { ok: true }; // cs:look: nothing to note
}

const runtime = new ContentRuntime(watched, {
    send,
    onMessage: (fn) => { push = fn; },
    doc: document,
    url: page,
    io: IntersectionObserver,
});
runtime.start().catch((e: unknown) => problem(`the buttons did not start: ${say(e)}`, e)).finally(status);

// ── The badge, and a reload when a new build is on disk ─────────────────
const timer = setInterval(async () => {
    if (document.hidden) return;
    status();
    try {
        const r = (await api.runtime.sendMessage({ t: 'dev:build' })) as { reload?: boolean } | null;
        if (!r?.reload) return;
    } catch {
        // The extension was loaded again (another tab saw the new build first) and this script is of the
        // old one, or the background did not answer: only the first is a reason to load the page again.
        if (api.runtime?.id) return;
    }
    clearInterval(timer);
    setTimeout(() => location.reload(), 1500); // the extension restarts first
}, 1500);
