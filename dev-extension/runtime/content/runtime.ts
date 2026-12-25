// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// What the content script does on a supported site, the same for every
// site module: put two small RANK buttons (UP and DOWN, each with its live
// vote count) next to each post and profile the module finds, and pass a
// click to the background.
//
// Security:
// - The buttons live in a closed shadow root: the page's styles do not
//   reach them and its scripts cannot read their text.
// - Only clicks made by the user count (event.isTrusted); a button the
//   page stretched, hid, moved or transformed does nothing.
// - Nothing else of the page is read or sent: the background gets the
//   platform, the profile and the post id, nothing more.
//
// Cost on a busy page:
// - No scan of the whole page on every change. The MutationObserver
//   callback looks only at the elements the page added: the items among
//   them (or around them) go into a work queue, deduplicated, processed in
//   slices of a few milliseconds at once (before the page paints: no
//   pop-in) and, for a burst, in idle time. An item already decorated is
//   skipped with one WeakMap lookup.
// - Page-level items (a profile header) are looked for when the address
//   changes, and while missing at most twice a second.
// - The page's theme is read once, then only when the page's own <html> /
//   <body> attributes or the system's scheme change, never in a loop
//   (getComputedStyle forces a style recalculation).
// - One style sheet for all the buttons (adopted), event handlers
//   delegated to each shadow root.
// - Counts: only the items on screen (IntersectionObserver, 200 px margin),
//   batched (BATCH_MAX a message, one message in flight, COALESCE_MS),
//   cached per item (COUNT_TTL_MS, LRU-bounded); the background answers at
//   once from its shared cache and pushes the rest when the node answers
//   (a skeleton until then). No timer works while the tab is hidden.
// - Optimistic votes: +1 at once on the clicked button, pending -> sent ->
//   confirmed, or failed (the +1 goes away); the background's next view,
//   newer than the click, replaces the local mark, so nothing counts twice.
import { compactXpi } from '../core/format';
import { TEST_BUILD } from '../core/ext';
import { LruTtl } from '../core/lru';
import type { Found, SiteModule } from '../modules/types';
import { Pump, WorkQueue, pageTimers, type Timers } from './schedule';
import { applyTheme, buildButtons, compactCount, pageIsDark, pageTheme, HOST_ATTR, HOST_H, HOST_W, MARK_W, BTN_W, SPRING_CSS, type ButtonsView, type PageTheme } from './view';
import { setWordsLang, w, type WordKey } from './words';

export { compactCount, pageIsDark, pageTheme, HOST_ATTR, HOST_H, HOST_W, MARK_W, BTN_W };

export interface ContentDeps {
    send: (msg: unknown) => Promise<unknown>;
    onMessage: (fn: (msg: unknown) => void) => void;
    doc: Document;
    url: () => URL;
    /** IntersectionObserver may be missing (tests): then every item is "visible". */
    io?: typeof IntersectionObserver;
    /** Clock (tests). */
    now?: () => number;
    /** Timers and idle callbacks (tests). */
    timers?: Timers;
}

export type Sentiment = 'positive' | 'negative';

/** What the background says of an item's votes. */
export interface CountView {
    /** Confirmed votes (in blocks: the node's RANK index). */
    up: number;
    down: number;
    /** Net burn-weighted score, sats. */
    ranking: number;
    /** Seen in the mempool or just sent, not yet in the confirmed counts. */
    pendingUp: number;
    pendingDown: number;
    pendingRanking: number;
    /** The user's own latest vote on it. */
    mine?: Sentiment;
    hidden?: boolean;
    listed?: boolean;
    /** When the background made this view (ms). */
    at: number;
    /** false: the background has not read the node's counts yet (a skeleton until it pushes them). */
    known?: boolean;
}

/** Where a vote made from this page is (the chip and the button). */
export type VoteState = '' | 'pending' | 'sent' | 'confirmed' | 'failed';

interface Item extends ButtonsView {
    found: Found;
    key: string;
    tipTimer: ReturnType<typeof setTimeout> | null;
    /** The chip opens towards the start of the line (no room on the right). */
    tipEnd?: boolean;
}

interface Local {
    id: number;
    s: Sentiment;
    at: number;
}

interface CountState {
    view: CountView | null;
    /** When this key was last asked for (0: never, or made stale). */
    askedAt: number;
    /** Optimistic local votes, shown until a view newer than them arrives. */
    local: Local[];
}

/** A neutral entry the background wrote with a vote (posts the user looked at). */
export interface NeutralShown {
    profile: string;
    post: string;
    url: string;
}

/** Count cache per item, and the batching rules (no request storms). */
export const COUNT_TTL_MS = 60_000;
/** A key the background did not know yet is asked again after this long (its push may have been lost). */
export const UNKNOWN_RETRY_MS = 8_000;
export const BATCH_MAX = 40;
export const MIN_GAP_MS = 150;
export const COALESCE_MS = 120;
/** At most this many items' count states are kept (LRU). */
export const COUNT_STATES_MAX = 2000;
/** How long the "+N looked at" note stays (unless opened). */
export const NEUTRAL_HOLD_MS = 15_000;
/** Page-level items (profile) are looked for at most this often while missing. */
const PAGE_SCAN_MS = 500;

/** The largest box the vote buttons ever take, with room. */
export const BUTTON_MAX_W = 220;
export const BUTTON_MAX_H = 80;

/**
 * Is the vote button shown as itself: its own small box, opaque, not
 * transformed, not taken out of the page's flow? `win`: the page's window
 * (getComputedStyle). Without a window (tests of the runtime in a bare
 * document) the answer is yes. Called on a click only.
 */
export function plainlyShown(host: Element, button: Element, win: (Window & typeof globalThis) | null | undefined, inner: Element[] = []): boolean {
    if (!win || typeof win.getComputedStyle !== 'function') return true;
    const box = (e: Element) => (typeof e.getBoundingClientRect === 'function' ? e.getBoundingClientRect() : null);
    // (0 x 0: a document that does no layout; a real page gives the button a size)
    const b = box(button);
    if (b && (b.width > BUTTON_MAX_W || b.height > BUTTON_MAX_H)) return false;
    // The host holds the buttons (a fixed size) and, when given, texts of its own in the flow
    // (`inner`; the status overlay is absolute and takes no room): wider than those means the
    // page stretched it.
    const h = box(host);
    const innerW = inner.reduce((a, e) => a + (box(e)?.width ?? 0), 0);
    if (h && (h.width > BUTTON_MAX_W + innerW || h.height > BUTTON_MAX_H)) return false;
    for (let e: Element | null = host, depth = 0; e && depth < 4; e = e.parentElement, depth++) {
        const cs = win.getComputedStyle(e);
        // (a page may dim a post; a button nobody can see is another matter)
        if (cs.opacity !== '' && Number(cs.opacity) < (depth === 0 ? 0.5 : 0.2)) return false;
        if (depth === 0) {
            if (cs.transform && cs.transform !== 'none') return false;
            if (cs.position === 'fixed' || cs.position === 'absolute' || cs.position === 'sticky') return false;
            if (cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false;
        }
    }
    return true;
}

function keyOf(f: Found): string {
    const t = f.target;
    if (t.platform === 'entity') return `entity/${t.key}`;
    return `${t.platform}/${t.profile}${t.post ? '/' + t.post : ''}`;
}

function titleKey(kind: Found['kind'], up: boolean): WordKey {
    if (kind === 'post') return up ? 'upPost' : 'downPost';
    if (kind === 'profile') return up ? 'upProfile' : 'downProfile';
    return up ? 'upItem' : 'downItem';
}

// X opens the post on a click anywhere in it: keep our clicks ours (one shared handler).
const STOP_EVENTS = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'contextmenu'] as const;
const stop = (e: Event) => e.stopPropagation();

export class ContentRuntime {
    private items = new Map<string, Item[]>();
    private byHost = new WeakMap<Element, Item>();
    /** The item each container (an article) holds: a second look costs one lookup. */
    private byContainer = new WeakMap<Element, Item>();
    private counts: LruTtl<string, CountState>;
    /** Hosts on screen (IntersectionObserver). */
    private visible = new Set<Element>();
    /** Keys asked for outside of visibility (hover with live counts off, after a confirmation). */
    private wanted = new Set<string>();
    /** Keys already reported as looked at (cs:look) on this page view. */
    private looked = new Set<string>();
    private refreshTimer: ReturnType<typeof setInterval> | null = null;
    private observer: MutationObserver | null = null;
    private themeObserver: MutationObserver | null = null;
    private io: IntersectionObserver | null = null;
    private queue: WorkQueue<Element>;
    private pump: Pump;
    private localSeq = 0;
    private theme: PageTheme = 'light';
    private lastUrl = '';
    private pageTimer: ReturnType<typeof setTimeout> | null = null;
    private pageScannedAt = -Infinity;
    private sweepTimer: ReturnType<typeof setTimeout> | null = null;
    private themeTimer: ReturnType<typeof setTimeout> | null = null;
    private unbind: Array<() => void> = [];
    private reduceMotion = false;
    enabled = false;
    quick = false;
    /** Counts of the items on screen (cs:hello `live`, default on); off: on hover or click only. */
    live = true;
    /** For the perf report and tests. */
    stats = { mutations: 0, candidates: 0, decorated: 0, pageScans: 0, themeReads: 0, batches: 0 };

    constructor(private readonly mod: SiteModule, private readonly deps: ContentDeps) {
        const now = () => this.now();
        const timers = deps.timers ?? pageTimers(deps.doc.defaultView as (Window & typeof globalThis) | null);
        this.counts = new LruTtl<string, CountState>(COUNT_STATES_MAX, COUNT_TTL_MS, now);
        this.queue = new WorkQueue<Element>((el) => this.decorate(el), timers, 6);
        this.pump = new Pump(() => this.flushBatch(), { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), now }, MIN_GAP_MS);
    }

    private now(): number {
        return this.deps.now ? this.deps.now() : Date.now();
    }

    /** The page's address, parsed once per change of location (not once per item or per mutation). */
    private urlCache: { loc: string; url: URL } | null = null;
    private url(): URL {
        const loc = this.deps.doc.location?.href ?? '';
        if (this.urlCache && loc && this.urlCache.loc === loc) return this.urlCache.url;
        this.urlCache = { loc, url: this.deps.url() };
        return this.urlCache.url;
    }

    private get win(): (Window & typeof globalThis) | null {
        return this.deps.doc.defaultView as (Window & typeof globalThis) | null;
    }

    async start(): Promise<void> {
        const hello = (await this.deps.send({ t: 'cs:hello', module: this.mod.id }).catch(() => null)) as { enabled?: boolean; quick?: boolean; live?: boolean; lang?: string } | null;
        if (!hello || !hello.enabled) return;
        // The language chosen in Settings (absent: the browser's).
        setWordsLang(hello.lang ?? null);
        this.enabled = true;
        this.quick = !!hello.quick;
        this.live = hello.live !== false;
        this.deps.onMessage((m) => this.onMessage(m));
        if (this.live && this.deps.io) {
            this.io = new this.deps.io((entries) => this.onIntersect(entries), { rootMargin: '200px 0px' });
        }
        const win = this.win;
        try {
            this.reduceMotion = !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        } catch {
            this.reduceMotion = false;
        }
        this.readTheme();
        // The whole page once; afterwards only what changes.
        this.scan(this.deps.doc);
        this.lastUrl = this.deps.url().href;
        const MO = win?.MutationObserver;
        if (MO && this.deps.doc.body) {
            this.observer = new MO((records) => this.onMutations(records));
            this.observer.observe(this.deps.doc.body, { childList: true, subtree: true });
            // The page's theme: X writes it on <html> / <body> (style, class).
            this.themeObserver = new MO(() => this.scheduleTheme());
            for (const el of [this.deps.doc.documentElement, this.deps.doc.body]) {
                if (el) this.themeObserver.observe(el, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
            }
            // A style sheet added to <head> may change the page's colours too.
            const head = this.deps.doc.head;
            if (head) this.themeObserver.observe(head, { childList: true });
        }
        try {
            const mq = win?.matchMedia?.('(prefers-color-scheme: dark)');
            if (mq && typeof mq.addEventListener === 'function') {
                const f = () => this.scheduleTheme();
                mq.addEventListener('change', f);
                this.unbind.push(() => mq.removeEventListener('change', f));
            }
        } catch {
            /* no media queries */
        }
        // Visible items whose counts are a minute old are asked again (this also renews the
        // background's subscriptions after its service worker restarted), only while the tab is shown.
        if (this.live) {
            const doc = this.deps.doc;
            const tick = () => {
                if (doc.visibilityState === 'hidden') return;
                if (this.due().length) this.pump.kick(0);
            };
            this.refreshTimer = setInterval(tick, COUNT_TTL_MS / 4);
            const vis = () => {
                if (doc.visibilityState !== 'hidden') tick();
            };
            doc.addEventListener('visibilitychange', vis);
            this.unbind.push(() => doc.removeEventListener('visibilitychange', vis));
        }
    }

    stop(): void {
        this.observer?.disconnect();
        this.themeObserver?.disconnect();
        this.io?.disconnect();
        this.queue.clear();
        this.pump.stop();
        for (const f of this.unbind.splice(0)) f();
        if (this.refreshTimer) clearInterval(this.refreshTimer);
        if (this.pageTimer) clearTimeout(this.pageTimer);
        if (this.sweepTimer) clearTimeout(this.sweepTimer);
        if (this.themeTimer) clearTimeout(this.themeTimer);
        this.refreshTimer = this.pageTimer = this.sweepTimer = this.themeTimer = null;
        for (const list of this.items.values()) for (const it of list) it.host.remove();
        this.items.clear();
        this.visible.clear();
        this.enabled = false;
    }

    // ── Finding items ─────────────────────────────────────────────────
    /** A theme read after a burst of changes (one style recalculation, not one per change). */
    private scheduleTheme(): void {
        if (this.themeTimer) return;
        this.themeTimer = setTimeout(() => {
            this.themeTimer = null;
            this.readTheme();
        }, 120);
    }

    private readTheme(): void {
        this.stats.themeReads++;
        const t = pageTheme(this.deps.doc);
        if (t === this.theme) return;
        this.theme = t;
        for (const list of this.items.values()) for (const it of list) applyTheme(it.host, t);
    }

    /** The MutationObserver: the items among / around the added elements, nothing else. */
    private onMutations(records: MutationRecord[]): void {
        this.stats.mutations += records.length;
        const sel = this.mod.itemSelector;
        const incremental = !!(sel && this.mod.scanItem);
        let removed = false;
        let added = false;
        for (const r of records) {
            if (r.removedNodes.length) removed = true;
            for (const n of r.addedNodes) {
                if (n.nodeType !== 1) continue; // text: X's counters and times
                const el = n as Element;
                if (el.hasAttribute(HOST_ATTR)) continue; // ours
                added = true;
                if (!incremental) continue;
                const around = el.closest(sel!);
                if (around) {
                    this.queue.add(around);
                    this.stats.candidates++;
                } else if (el.firstElementChild) {
                    for (const c of el.querySelectorAll(sel!)) {
                        this.queue.add(c);
                        this.stats.candidates++;
                    }
                }
            }
        }
        const href = this.url().href; // (one parse of the address per batch of mutations)
        if (this.queue.size) this.queue.drainNow();
        if (href !== this.lastUrl) {
            this.lastUrl = href;
            this.schedulePageScan(0);
        } else if (added) this.schedulePageScan(PAGE_SCAN_MS);
        if (removed) this.scheduleSweep();
    }

    /** Page-level items (or, for a module without incremental scanning, the whole page), throttled. */
    private schedulePageScan(ms: number): void {
        if (this.pageTimer) {
            if (ms > 0) return;
            clearTimeout(this.pageTimer);
        }
        const wait = Math.max(ms, this.pageScannedAt + PAGE_SCAN_MS - this.now(), 0);
        const urgent = ms === 0;
        this.pageTimer = setTimeout(() => {
            this.pageTimer = null;
            this.pageScannedAt = this.now();
            this.stats.pageScans++;
            if (this.mod.itemSelector && this.mod.scanItem) {
                // A page item still in place needs nothing (unless the address changed).
                const have = [...this.items.values()].some((l) => l.some((it) => it.found.kind !== 'post' && it.host.isConnected));
                if (!have || urgent) this.place(this.mod.scanPage ? this.mod.scanPage(this.deps.doc, this.deps.url()) : []);
            } else this.scan(this.deps.doc);
        }, wait);
    }

    /** Forget the items the page removed (at most once a second). */
    private scheduleSweep(): void {
        if (this.sweepTimer) return;
        this.sweepTimer = setTimeout(() => {
            this.sweepTimer = null;
            this.sweep();
        }, 1000);
    }

    private sweep(): void {
        for (const [k, list] of this.items) {
            const kept = list.filter((it) => it.host.isConnected);
            if (kept.length === list.length) continue;
            for (const it of list) {
                if (it.host.isConnected) continue;
                this.visible.delete(it.host);
                this.io?.unobserve(it.host);
            }
            if (kept.length) this.items.set(k, kept);
            else this.items.delete(k);
        }
    }

    /** One item element (an article): its buttons, unless they are already there. */
    private decorate(el: Element): void {
        if (!el.isConnected || !this.mod.scanItem) return;
        const had = this.byContainer.get(el);
        if (had && had.host.isConnected && el.contains(had.host)) return;
        const f = this.mod.scanItem(el, this.urlCache?.url ?? this.url());
        if (f) this.place([f]);
    }

    /** Add buttons for the items found under `root` (the whole page at start). Returns how many were added. */
    scan(root: ParentNode): number {
        const found = this.mod.scan(root, this.deps.url());
        const n = this.place(found);
        this.sweep();
        return n;
    }

    private place(found: Found[]): number {
        let added = 0;
        for (const f of found) {
            const key = keyOf(f);
            const had = this.byContainer.get(f.container);
            if (had && had.key === key && had.host.isConnected && f.container.contains(had.host)) continue;
            // Already there for this container (a node the page moved)?
            if (!had && f.container.querySelector(`[${HOST_ATTR}="${CSS.escape(key)}"]`)) continue;
            if (f.place === 'after' && f.anchor.nextElementSibling?.getAttribute(HOST_ATTR) === key) continue;
            if (f.kind === 'profile' && (this.items.get(key) || []).some((it) => it.host.isConnected)) continue;
            const item = this.render(f, key);
            const list = (this.items.get(key) || []).filter((it) => it.host.isConnected);
            list.push(item);
            this.items.set(key, list);
            this.byHost.set(item.host, item);
            this.byContainer.set(f.container, item);
            this.paintItem(item);
            if (this.live) {
                if (this.io) this.io.observe(item.host);
                else this.visible.add(item.host); // no IntersectionObserver: every item counts as on screen
            }
            added++;
            this.stats.decorated++;
        }
        if (added && this.live && !this.io) this.pump.kick(COALESCE_MS);
        return added;
    }

    private render(f: Found, key: string): Item {
        const d = this.deps.doc;
        const view = buildButtons(d, key, { up: w(titleKey(f.kind, true)), down: w(titleKey(f.kind, false)) });
        applyTheme(view.host, this.theme);
        const item: Item = { ...view, found: f, key, tipTimer: null };
        // One listener per event type on the shadow root (delegation).
        const which = (ev: Event): [HTMLButtonElement, Sentiment] | null => {
            const t = ev.target as Element | null;
            const b = t && typeof t.closest === 'function' ? (t.closest('button') as HTMLButtonElement | null) : null;
            if (b === item.up) return [b, 'positive'];
            if (b === item.down) return [b, 'negative'];
            return null;
        };
        // A deliberate look: the pointer on a button, or its keyboard focus.
        const look = (ev: Event) => {
            if (!ev.isTrusted || !which(ev)) return;
            this.look(key);
        };
        view.shadow.addEventListener('pointerover', look);
        view.shadow.addEventListener('focusin', look);
        // One click = one vote in this button's direction (default amount).
        view.shadow.addEventListener('click', (ev) => {
            const hit = which(ev);
            if (!hit) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (!ev.isTrusted) return; // a click made by a page script
            // The host element lives in the page: its rules can stretch it over the whole
            // window or hide it, so that any click of the user lands on this button and
            // burns coins. A button that is not plainly shown as itself does nothing.
            if (!plainlyShown(item.host, hit[0], this.win)) {
                this.showTip(item, w('altered'), 'err');
                return;
            }
            this.look(key);
            void this.vote(item, hit[1], false);
        });
        // Right-click: choose the amount of this vote (the extension's window), this direction preselected.
        view.shadow.addEventListener('contextmenu', (ev) => {
            const hit = which(ev);
            if (!hit) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (!ev.isTrusted) return;
            void this.vote(item, hit[1], true);
        });
        for (const t of STOP_EVENTS) view.host.addEventListener(t, stop);
        if (f.place === 'append') f.anchor.append(view.host);
        else if (f.place === 'prepend') f.anchor.prepend(view.host);
        else f.anchor.after(view.host);
        return item;
    }

    // ── Status chip ────────────────────────────────────────────────────
    /**
     * Where the chip opens, decided once when a vote starts (one layout read
     * on a click, never in a loop): towards the end of the line when the
     * page has no room on the right, and never wider than the room there is,
     * so a long message stays on the page (the whole text is the chip's
     * title and is read by screen readers).
     */
    private placeTip(it: Item): void {
        const win = this.win;
        if (!win || typeof it.host.getBoundingClientRect !== 'function') return;
        const r = it.host.getBoundingClientRect();
        const vw = win.innerWidth || 0;
        if (!vw || !r.width) return;
        const right = vw - (r.left + MARK_W - 4) - 8; // room from the chip's start to the page's edge
        const left = r.right - 8; // room when it opens towards the start
        const end = right < 220 && left > right;
        it.tipEnd = end;
        it.tip.style.setProperty('--tip-max', `${Math.max(120, Math.min(300, Math.floor(end ? left : right)))}px`);
    }

    private showTip(it: Item, text: string, tone: '' | 'ok' | 'err' | 'busy' = '', ms?: number): void {
        if (it.tipTimer) clearTimeout(it.tipTimer);
        it.tipTimer = null;
        it.tipText.textContent = text;
        it.tip.title = text;
        it.tip.className = 'tip' + (text ? ' on' : '') + (tone ? ' ' + tone : '') + (it.tipEnd ? ' end' : '');
        const hold = ms ?? (tone === 'err' ? 8000 : tone === 'ok' ? 4000 : 0);
        if (text && hold > 0) {
            it.tipTimer = setTimeout(() => {
                it.tipTimer = null;
                it.tip.classList.remove('on');
            }, hold);
        }
    }

    private tipAll(key: string, text: string, tone: '' | 'ok' | 'err' | 'busy' = '', ms?: number): void {
        for (const it of this.items.get(key) || []) this.showTip(it, text, tone, ms);
    }

    /** The vote state on the buttons (and, in test builds only, on the host for the e2e checks). */
    private markState(key: string, state: VoteState, sentiment?: Sentiment): void {
        for (const it of this.items.get(key) || []) {
            for (const [b, s] of [[it.up, 'positive'], [it.down, 'negative']] as const) {
                const on = !sentiment || sentiment === s;
                b.classList.toggle('pending', on && state === 'pending');
                b.classList.remove('failed');
                if (on && state === 'failed') {
                    // (restart the shake on the next frame: no layout read to restart it)
                    const win = this.win;
                    if (win && typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(() => b.classList.add('failed'));
                    else b.classList.add('failed');
                }
            }
            if (TEST_BUILD) {
                if (state) it.host.setAttribute('data-lotus-state', state);
                else it.host.removeAttribute('data-lotus-state');
            }
        }
    }

    // ── Votes ──────────────────────────────────────────────────────────
    private async vote(it: Item, sentiment: Sentiment, choose: boolean): Promise<void> {
        const key = it.key;
        for (const x of this.items.get(key) || []) this.placeTip(x);
        let local: Local | null = null;
        if (!choose) {
            // Optimistic: +1 pending on this button at once.
            local = { id: ++this.localSeq, s: sentiment, at: this.now() };
            this.state(key).local.push(local);
            this.paint(key);
            this.markState(key, 'pending', sentiment);
            this.bump(it, sentiment);
        }
        this.tipAll(key, choose ? w('choose') : w('sending'), choose ? '' : 'busy', choose ? 6000 : 15000);
        try {
            const msg = { t: 'cs:vote', module: this.mod.id, target: it.found.target, choose, sentiment };
            type VoteAnswer = { result?: string; txid?: string; error?: string; reason?: string; neutral?: unknown; counts?: unknown } | null;
            let r: VoteAnswer;
            try {
                r = (await this.deps.send(msg)) as VoteAnswer;
            } catch {
                r = null; // the message did not come back: like no answer
            }
            if (!r && !choose) {
                // No answer from the background (stopped during the hand?): the vote may be out; its state comes by cs:vote-state.
                this.dropLocal(key, local);
                this.setState(key, 'unknown', undefined, undefined, sentiment);
                return;
            }
            if (!r || r.result === 'error') throw new Error(r?.error || w('noAnswer'));
            if (r.result === 'sent') {
                if (isView(r.counts)) {
                    this.dropLocal(key, local);
                    this.apply(key, r.counts);
                }
                this.setState(key, 'sent', r.txid, undefined, sentiment);
                this.showNeutral(key, Array.isArray(r.neutral) ? (r.neutral as NeutralShown[]) : []);
            } else if (r.result === 'unknown') {
                // Handed without an answer: it may have been sent, the wallet checks it (never "failed").
                this.dropLocal(key, local);
                this.setState(key, 'unknown', r.txid, undefined, sentiment);
            } else {
                this.dropLocal(key, local);
                this.markState(key, '');
                if (r.result === 'opened' && !choose) {
                    this.tipAll(key, r.reason === 'budget' ? w('budget') : r.reason === 'off' ? w('confirmWindow') : w('unlock'), '', 8000);
                }
            }
        } catch (e) {
            this.dropLocal(key, local);
            this.markState(key, 'failed', sentiment);
            this.tipAll(key, e instanceof Error ? w('failedWith', { e: e.message.slice(0, 70) }) : w('failed'), 'err');
        }
    }

    /** The clicked arrow pops (a short spring on transform: no layout). */
    private bump(it: Item, sentiment: Sentiment): void {
        if (this.reduceMotion) return;
        const ico = (sentiment === 'positive' ? it.up : it.down).querySelector('.ico') as HTMLElement | null;
        if (!ico || typeof ico.animate !== 'function') return;
        try {
            ico.animate([{ transform: 'scale(.7)' }, { transform: 'scale(1)' }], { duration: 520, easing: SPRING_CSS });
        } catch {
            /* linear() easing unknown: no bump */
        }
    }

    private dropLocal(key: string, local: Local | null): void {
        if (!local) return;
        const st = this.state(key);
        const before = st.local.length;
        st.local = st.local.filter((l) => l.id !== local.id);
        if (st.local.length !== before) this.paint(key);
    }

    /** The posts looked at that this vote carried: "+N looked at", a list on click. Built with DOM calls (no HTML string). */
    private showNeutral(key: string, list: NeutralShown[]): void {
        const d = this.deps.doc;
        for (const it of this.items.get(key) || []) {
            it.extra.replaceChildren();
            const ok = list.filter((n) => n && typeof n.profile === 'string' && typeof n.post === 'string' && typeof n.url === 'string' && n.url.startsWith('https://'));
            if (!ok.length) continue;
            const det = d.createElement('details');
            const sum = d.createElement('summary');
            sum.textContent = w('looked', { n: ok.length });
            sum.title = w('lookedTitle', { n: ok.length });
            const ul = d.createElement('ul');
            for (const n of ok) {
                const li = d.createElement('li');
                const a = d.createElement('a');
                a.href = n.url;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.textContent = `@${n.profile} · ${w('post')} …${n.post.slice(-6)}`;
                li.append(a);
                ul.append(li);
            }
            const why = d.createElement('li');
            why.className = 'why';
            why.textContent = w('lookedWhy');
            ul.append(why);
            det.append(sum, ul);
            it.extra.append(det);
            // Gone after a while unless the user opened it (then when closed).
            const fade = () => setTimeout(() => {
                if (det.open) det.addEventListener('toggle', () => { if (!det.open) fade(); }, { once: true });
                else det.remove();
            }, NEUTRAL_HOLD_MS);
            fade();
        }
    }

    private setState(key: string, state: string, txid?: string, error?: string, sentiment?: Sentiment): void {
        const words: Record<string, string> = { sent: w('sent'), unknown: w('unknown'), counted: w('confirmed'), checked: w('checked'), failed: w('failed'), cancelled: '' };
        const text = state === 'failed' && error ? w('failedWith', { e: error.slice(0, 60) }) : words[state] ?? state;
        const tone = state === 'failed' ? 'err' : state === 'unknown' ? 'busy' : state ? 'ok' : '';
        for (const it of this.items.get(key) || []) {
            this.showTip(it, text, tone);
            if (txid) it.tip.title = txid;
        }
        const vs: VoteState = state === 'unknown' ? 'pending' : state === 'sent' ? 'sent' : state === 'counted' || state === 'checked' ? 'confirmed' : state === 'failed' ? 'failed' : '';
        this.markState(key, vs, sentiment);
        if (state === 'counted' || state === 'checked' || state === 'failed') {
            // The confirmed counts changed (or the vote is gone): ask again.
            this.state(key).askedAt = 0;
            this.wanted.add(key);
            this.pump.kick(500);
        }
    }

    private onMessage(m: unknown): void {
        const msg = m as { t?: string; key?: string; state?: string; txid?: string; error?: string; counts?: unknown };
        if (msg?.t === 'cs:vote-state' && typeof msg.key === 'string' && typeof msg.state === 'string') this.setState(msg.key, msg.state, msg.txid, msg.error);
        if (msg?.t === 'cs:counts' && msg.counts && typeof msg.counts === 'object') {
            for (const [k, v] of Object.entries(msg.counts as Record<string, unknown>)) if (this.items.has(k) && isView(v)) this.apply(k, v);
        }
        if (msg?.t === 'cs:disable') this.stop();
    }

    // ── Counts ─────────────────────────────────────────────────────────
    private state(key: string): CountState {
        let s = this.counts.get(key);
        if (!s) {
            s = { view: null, askedAt: 0, local: [] };
            this.counts.set(key, s);
        }
        return s;
    }

    /** A view of the background: the newest wins; it replaces the local marks older than it. */
    private apply(key: string, v: CountView): void {
        const st = this.state(key);
        const at = Number(v.at) || 0;
        if (st.view && at < (Number(st.view.at) || 0)) return; // an older answer arriving late
        // Not read from the node yet: a view already read stays until the push.
        if (v.known === false && st.view && st.view.known !== false) return;
        st.view = v;
        st.local = st.local.filter((l) => l.at > at);
        this.paint(key);
    }

    /** What the buttons of `key` show (for the UI and tests). */
    shown(key: string): { up: number; down: number; pendingUp: number; pendingDown: number; known: boolean } {
        const st = this.counts.peek(key)?.value;
        const pv = st?.view ?? null; // pending numbers count even before the confirmed ones are read
        const v = pv && pv.known !== false ? pv : null;
        const lu = st ? st.local.filter((l) => l.s === 'positive').length : 0;
        const ld = st ? st.local.length - lu : 0;
        const pendingUp = (pv ? Number(pv.pendingUp) || 0 : 0) + lu;
        const pendingDown = (pv ? Number(pv.pendingDown) || 0 : 0) + ld;
        return { up: (v ? Number(v.up) || 0 : 0) + pendingUp, down: (v ? Number(v.down) || 0 : 0) + pendingDown, pendingUp, pendingDown, known: !!v };
    }

    private paint(key: string): void {
        for (const it of this.items.get(key) || []) this.paintItem(it);
    }

    private paintItem(it: Item): void {
        const st = this.counts.peek(it.key)?.value;
        const v = st?.view ?? null;
        // Entities: the node's display rule. Hidden: nothing at all.
        if (v?.hidden) {
            it.host.style.display = 'none';
            return;
        }
        const s = this.shown(it.key);
        const known = s.known || !!st?.local.length;
        const notListed = v?.listed === false;
        const one = (b: HTMLButtonElement, n: HTMLElement, total: number, pending: number, up: boolean) => {
            // Unknown: a skeleton while live counts load; '·' when counts come on a look only.
            const text = notListed ? '–' : known ? compactCount(total) : this.live ? '' : '·';
            const was = n.textContent;
            if (was !== text) {
                n.textContent = text;
                // A new number rolls in (a change of a number already shown, on screen only).
                if (was && text && !this.reduceMotion && this.visible.has(it.host) && typeof n.animate === 'function') {
                    try {
                        n.animate([{ transform: 'translateY(55%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: SPRING_CSS });
                    } catch {
                        /* no linear() */
                    }
                }
            }
            n.classList.toggle('skel', !known && !notListed && this.live);
            n.classList.toggle('pend', pending > 0);
            const lines = [w(titleKey(it.found.kind, up))];
            if (notListed) lines.push(w('notListed'));
            else if (known) {
                lines.push(pending ? w('countsPending', { n: total - pending, p: pending }) : w('counts', { n: total }));
                if (v && v.known !== false) lines.push(w('score', { x: compactXpi((Number(v.ranking) || 0) + (Number(v.pendingRanking) || 0)) }));
            } else lines.push(w('loading'));
            const label = lines.join('. ');
            lines.push(w('hint'));
            const title = lines.join('\n');
            if (b.title !== title) {
                b.title = title;
                b.setAttribute('aria-label', label);
            }
            b.classList.toggle('mine', v?.mine === (up ? 'positive' : 'negative'));
        };
        one(it.up, it.upN, s.up, s.pendingUp, true);
        one(it.down, it.downN, s.down, s.pendingDown, false);
    }

    private onIntersect(entries: IntersectionObserverEntry[]): void {
        let more = false;
        for (const e of entries) {
            // (the skeleton breathes on screen only: no animation work for the rest of the page)
            if (e.isIntersecting) {
                if (!this.visible.has(e.target)) more = true;
                this.visible.add(e.target);
                e.target.setAttribute('data-lotus-vis', '');
            } else {
                this.visible.delete(e.target);
                e.target.removeAttribute('data-lotus-vis');
            }
        }
        if (more) this.pump.kick(COALESCE_MS);
    }

    private look(key: string): void {
        if (!this.live) {
            // Live counts off: counts only for what the user looks at.
            const st = this.state(key);
            if (!st.view || this.now() - st.askedAt >= COUNT_TTL_MS) {
                this.wanted.add(key);
                this.pump.kick(COALESCE_MS);
            }
        }
        if (this.looked.has(key)) return;
        this.looked.add(key);
        const t = this.items.get(key)?.[0]?.found.target;
        if (t) void this.deps.send({ t: 'cs:look', module: this.mod.id, targets: [t] }).catch(() => {});
    }

    /** The keys to ask for now: the wanted ones, and the visible ones whose counts are stale. */
    private due(): string[] {
        const now = this.now();
        const out: string[] = [];
        const seen = new Set<string>();
        const add = (k: string) => {
            if (seen.has(k) || !this.items.has(k)) return;
            seen.add(k);
            out.push(k);
        };
        for (const k of this.wanted) add(k);
        for (const h of this.visible) {
            const it = this.byHost.get(h);
            if (!it || !h.isConnected) continue;
            const st = this.counts.peek(it.key)?.value;
            const ttl = st?.view && st.view.known === false ? UNKNOWN_RETRY_MS : COUNT_TTL_MS;
            if (!st || !st.askedAt || now - st.askedAt >= ttl) add(it.key);
        }
        return out;
    }

    /** Send one batch now (tests). */
    async flush(): Promise<void> {
        await this.flushBatch();
    }

    /** One batch of at most BATCH_MAX keys (one at a time: the pump). Returns whether more are due. */
    private async flushBatch(): Promise<boolean> {
        if (!this.enabled) return false;
        const keys = this.due().slice(0, BATCH_MAX);
        if (!keys.length) return false;
        const now = this.now();
        for (const k of keys) {
            this.wanted.delete(k);
            this.state(k).askedAt = now;
        }
        const targets = keys.map((k) => this.items.get(k)?.[0]?.found.target).filter(Boolean);
        this.stats.batches++;
        const r = (await this.deps.send({ t: 'cs:scores', module: this.mod.id, targets }).catch(() => null)) as { scores?: Record<string, unknown> } | null;
        for (const k of keys) {
            const v = r?.scores?.[k];
            if (isView(v)) this.apply(k, { ...v, at: Number(v.at) || now });
        }
        return this.due().length > 0;
    }

    /** For tests. */
    keys(): string[] {
        return [...this.items.keys()];
    }
}

function isView(v: unknown): v is CountView {
    if (!v || typeof v !== 'object') return false;
    const o = v as Record<string, unknown>;
    return (typeof o.up === 'number' && typeof o.down === 'number') || o.hidden === true || o.listed === false;
}
