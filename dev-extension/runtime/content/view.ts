// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// The RANK UP / RANK DOWN buttons a content script puts on a page: their
// look, built with DOM calls (no HTML string), in a closed shadow root.
//
// - One style sheet for every host on the page (a constructed sheet
//   adopted by each shadow root; a <style> where a browser refuses that),
//   parsed once.
// - Fixed size (HOST_W x HOST_H): a count that changes, a click, a status
//   never resize the host; statuses are an overlay (position: absolute).
// - Motion only on transform and opacity (no layout), spring-like easing
//   (CSS linear() where supported), nothing at all with
//   prefers-reduced-motion.
// - Theme: the page's own (X: light, dim, lights out), as an attribute on
//   the host, so a theme change is one attribute per host, no restyle of
//   the page.
// - The page's font (X's Chirp when it has it): the buttons look like X's
//   own action bar; the extension's fonts are not exposed to pages (no
//   web-accessible resources).

export const HOST_ATTR = 'data-lotus-rank';
/** The fixed size of the host (px): the mark, two buttons. */
export const MARK_W = 18;
export const BTN_W = 61;
export const HOST_W = MARK_W + 2 * BTN_W;
export const HOST_H = 34;

/** A spring (stiffness 170, damping 16), sampled for CSS linear(); a cubic-bezier where linear() is missing. */
export const SPRING_CSS = 'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1)';
export const SPRING_FALLBACK = 'cubic-bezier(.34,1.56,.64,1)';

export const CSS_TEXT = `
:host{all:initial;position:relative;display:inline-flex;align-items:center;vertical-align:middle;box-sizing:border-box;width:${HOST_W}px;min-width:${HOST_W}px;max-width:${HOST_W}px;height:${HOST_H}px;flex:0 0 ${HOST_W}px;margin:0;contain:layout style;font:400 13px/16px TwitterChirp,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{--ink:rgb(83,100,113);--up:#b82273;--up-soft:rgba(192,38,122,.12);--down:#c2312f;--down-soft:rgba(194,49,47,.12);--chip:#0f1419;--chip-fg:#fff;--ok:#067a45;--bad:#c2312f;--panel:#fff;--panel-fg:#0f1419;--line:rgba(83,100,113,.28);--shadow:0 6px 18px rgba(15,20,25,.16),0 1px 3px rgba(15,20,25,.1);--spring:${SPRING_FALLBACK};--ease:cubic-bezier(.2,.8,.2,1);position:relative;display:flex;align-items:center;width:100%;height:100%;color:var(--ink)}
@supports (transition-timing-function:linear(0,1)){.wrap{--spring:${SPRING_CSS}}}
:host([data-lotus-theme="dark"]) .wrap{--ink:rgb(113,118,123);--up:#f06fad;--up-soft:rgba(240,111,173,.16);--down:#f47b7b;--down-soft:rgba(244,123,123,.16);--chip:#e7e9ea;--chip-fg:#0f1419;--ok:#3ccf91;--bad:#f47b7b;--panel:#16181c;--panel-fg:#e7e9ea;--line:rgba(113,118,123,.42);--shadow:0 6px 22px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.06)}
:host([data-lotus-dim]) .wrap{--ink:rgb(139,152,165);--panel:#1e2732;--line:rgba(139,152,165,.4)}
.mark{flex:0 0 ${MARK_W}px;width:${MARK_W}px;height:16px;display:flex;align-items:center}
.mark svg{width:14px;height:14px;transition:transform .5s var(--spring)}
.wrap:hover .mark svg{transform:rotate(-8deg) scale(1.06)}
button{all:unset;box-sizing:border-box;cursor:pointer;flex:0 0 ${BTN_W}px;width:${BTN_W}px;height:${HOST_H}px;display:inline-flex;align-items:center;gap:4px;padding:0 4px;border-radius:999px;color:var(--ink);-webkit-tap-highlight-color:transparent;transition:color .18s var(--ease)}
.ico{position:relative;flex:0 0 18px;width:18px;height:18px;display:grid;place-items:center;transition:transform .45s var(--spring)}
.ico::before{content:"";position:absolute;inset:-8px;border-radius:999px;background:var(--soft,transparent);transform:scale(.35);opacity:0;transition:transform .45s var(--spring),opacity .2s var(--ease)}
.ico svg{position:relative;width:18px;height:18px;overflow:visible}
.ico path{transition:fill-opacity .2s var(--ease)}
button.up{--tone:var(--up);--soft:var(--up-soft)}
button.down{--tone:var(--down);--soft:var(--down-soft)}
button:hover,button:focus-visible,button.mine{color:var(--tone)}
button:hover .ico::before,button:focus-visible .ico::before{transform:scale(1);opacity:1}
button.up:hover .ico{transform:translateY(-1px)}
button.down:hover .ico{transform:translateY(1px)}
button:active .ico{transform:scale(.84);transition-duration:.08s}
button.mine path{fill:currentColor;fill-opacity:.22}
button:focus-visible{outline:2px solid var(--tone);outline-offset:-2px}
.n{display:inline-block;width:4ch;min-width:4ch;max-width:4ch;height:16px;line-height:16px;overflow:hidden;white-space:nowrap;font-variant-numeric:tabular-nums;text-align:start}
.n.pend{color:var(--tone);font-style:italic;text-decoration:underline dotted;text-underline-offset:3px}
.n.skel{color:transparent}
.n.skel::before{content:"";display:inline-block;vertical-align:top;margin-top:3.5px;width:2.4ch;height:9px;border-radius:5px;background:var(--ink);opacity:.16}
:host([data-lotus-vis]) .n.skel::before{animation:breathe 1.6s ease-in-out infinite}
button.pending .ico::after{content:"";position:absolute;inset:-4px;border-radius:999px;border:1.5px solid var(--tone);opacity:0;animation:ring 1.1s var(--ease) infinite}
button.failed{animation:shake .42s var(--ease)}
.tip{position:absolute;bottom:calc(100% + 4px);inset-inline-start:${MARK_W - 4}px;z-index:2147483647;pointer-events:none;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;max-width:var(--tip-max,300px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:4px 9px 4px 7px;border-radius:999px;font-size:12px;line-height:16px;font-weight:600;background:var(--chip);color:var(--chip-fg);box-shadow:var(--shadow);opacity:0;visibility:hidden;transform:translateY(4px) scale(.94);transform-origin:0 100%;transition:opacity .16s var(--ease),transform .4s var(--spring),visibility 0s linear .16s}
.tip.end{inset-inline-start:auto;inset-inline-end:0;transform-origin:100% 100%}
.tip.on{opacity:1;visibility:visible;transform:none;transition:opacity .16s var(--ease),transform .4s var(--spring),visibility 0s}
.tip::before{content:"";flex:none;display:grid;place-items:center;width:12px;height:12px;font-size:11px;line-height:12px;font-weight:800;background:radial-gradient(circle,currentColor 0 3.5px,transparent 4px);opacity:.6}
.tip.busy::before{animation:breathe 1s ease-in-out infinite}
.tip.ok{background:var(--ok);color:#fff}
.tip.ok::before{content:"\\2713";background:none;opacity:1}
.tip.err{background:var(--bad);color:#fff}
.tip.err::before{content:"!";background:none;opacity:1}
.tip-t{overflow:hidden;text-overflow:ellipsis}
.extra{position:absolute;top:100%;inset-inline-start:${MARK_W}px;z-index:2147483646;font-size:11px;line-height:14px}
.extra:empty{display:none}
.extra summary{cursor:pointer;list-style:none;white-space:nowrap;padding:2px 8px;border-radius:999px;background:var(--panel);color:var(--ink);border:1px solid var(--line);transition:border-color .15s var(--ease)}
.extra summary:hover{border-color:var(--ink)}
.extra summary::-webkit-details-marker{display:none}
.extra summary:focus-visible{outline:2px solid var(--up);outline-offset:1px}
.extra ul{position:absolute;top:100%;inset-inline-start:0;margin:6px 0 0;padding:8px 12px;list-style:none;min-width:220px;max-width:320px;max-height:240px;overflow:auto;background:var(--panel);color:var(--panel-fg);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);transform-origin:0 0;animation:pop .32s var(--spring)}
.extra li{padding:3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.extra a{color:inherit}
.extra .why{white-space:normal;color:var(--ink);margin-top:4px}
@keyframes breathe{50%{opacity:.34}}
@keyframes ring{0%{transform:scale(.7);opacity:.7}100%{transform:scale(1.35);opacity:0}}
@keyframes shake{20%{transform:translateX(-3px)}40%{transform:translateX(3px)}60%{transform:translateX(-2px)}80%{transform:translateX(1px)}}
@keyframes pop{from{transform:scale(.92);opacity:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition-duration:0s!important;animation:none!important}}
@media (forced-colors:active){button:focus-visible{outline-color:Highlight}.tip{border:1px solid CanvasText}}
`;

const NS = 'http://www.w3.org/2000/svg';

/** The official Lotus mark, its 16 px drawing. */
export function logo(d: Document): SVGSVGElement {
    const svg = d.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    const disc = d.createElementNS(NS, 'circle');
    for (const [k, v] of [['cx', '8'], ['cy', '8'], ['r', '8'], ['fill', '#C0267A']]) disc.setAttribute(k, v);
    svg.append(disc);
    for (const dPath of ['M5.5 3H8.5L7 9.5H9.5L9 12H3.5Z', 'M12 5h1v1h-1ZM12 6h1v1h-1ZM10 7h1v1h-1ZM12 7h1v1h-1ZM14 7h1v1h-1ZM10 8h2v1h-2ZM13 8h2v1h-2ZM11 9h3v1h-3Z']) {
        const p = d.createElementNS(NS, 'path');
        p.setAttribute('d', dPath);
        p.setAttribute('fill', '#FFF');
        svg.append(p);
    }
    return svg;
}

/** An arrow drawn like X's action icons (18 px box, 1.75 stroke). */
export function arrow(d: Document, up: boolean): SVGSVGElement {
    const svg = d.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = d.createElementNS(NS, 'path');
    p.setAttribute('d', up ? 'M12 4.5l7 9h-4.25v6h-5.5v-6H5z' : 'M12 19.5l-7-9h4.25v-6h5.5v6H19z');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.75');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
    return svg;
}

/**
 * The page's one style sheet for the hosts. A constructed sheet when the
 * browser lets the content script's world adopt it; null otherwise (then
 * each shadow root gets a <style>, which browsers also share internally).
 */
const sheets = new WeakMap<Document, CSSStyleSheet | null>();
const adoptedOk = new WeakSet<Document>();
function sharedSheet(d: Document): CSSStyleSheet | null {
    if (sheets.has(d)) return sheets.get(d)!;
    let sheet: CSSStyleSheet | null = null;
    try {
        const C = (d.defaultView as (Window & typeof globalThis) | null)?.CSSStyleSheet;
        if (C && 'replaceSync' in C.prototype) {
            sheet = new C();
            sheet.replaceSync(CSS_TEXT);
        }
    } catch {
        sheet = null;
    }
    sheets.set(d, sheet);
    return sheet;
}

export function styleShadow(d: Document, shadow: ShadowRoot): void {
    const sheet = sharedSheet(d);
    if (sheet) {
        try {
            shadow.adoptedStyleSheets = [sheet];
            if (adoptedOk.has(d)) return;
            if (shadow.adoptedStyleSheets.length === 1) {
                adoptedOk.add(d);
                return;
            }
        } catch {
            /* Firefox content scripts: sheets of the extension's world may be refused */
        }
        sheets.set(d, null);
    }
    const style = d.createElement('style');
    style.textContent = CSS_TEXT;
    shadow.prepend(style);
}

export interface ButtonsView {
    host: HTMLElement;
    shadow: ShadowRoot;
    wrap: HTMLElement;
    up: HTMLButtonElement;
    down: HTMLButtonElement;
    upN: HTMLElement;
    downN: HTMLElement;
    tip: HTMLElement;
    tipText: HTMLElement;
    extra: HTMLElement;
}

/** The inside of a host, built once per page and cloned for each host (cheaper than building it each time). */
const templates = new WeakMap<Document, HTMLElement>();
function template(d: Document): HTMLElement {
    let t = templates.get(d);
    if (t) return t;
    const wrap = d.createElement('span');
    wrap.className = 'wrap';
    const mark = d.createElement('span');
    mark.className = 'mark';
    mark.append(logo(d));
    const mk = (up: boolean): HTMLButtonElement => {
        const b = d.createElement('button');
        b.type = 'button';
        b.className = up ? 'up' : 'down';
        const ico = d.createElement('span');
        ico.className = 'ico';
        ico.append(arrow(d, up));
        const n = d.createElement('span');
        n.className = 'n skel';
        n.setAttribute('aria-hidden', 'true');
        b.append(ico, n);
        return b;
    };
    const tip = d.createElement('span');
    tip.className = 'tip';
    tip.setAttribute('role', 'status');
    tip.setAttribute('aria-live', 'polite');
    const tipText = d.createElement('span');
    tipText.className = 'tip-t';
    tip.append(tipText);
    const extra = d.createElement('span');
    extra.className = 'extra';
    wrap.append(mark, mk(true), mk(false), tip, extra);
    templates.set(d, (t = wrap));
    return t;
}

/** The host and its closed shadow root, not yet in the page. */
export function buildButtons(d: Document, key: string, labels: { up: string; down: string }): ButtonsView {
    const host = d.createElement('span');
    host.setAttribute(HOST_ATTR, key);
    // The fixed box, also in the element's own style (it comes before the page's rules).
    host.style.cssText = HOST_STYLE;
    const shadow = host.attachShadow({ mode: 'closed' });
    const wrap = template(d).cloneNode(true) as HTMLElement;
    const [, up, down, tip, extra] = wrap.children as unknown as [HTMLElement, HTMLButtonElement, HTMLButtonElement, HTMLElement, HTMLElement];
    up.setAttribute('aria-label', labels.up);
    up.title = labels.up;
    down.setAttribute('aria-label', labels.down);
    down.title = labels.down;
    shadow.append(wrap);
    styleShadow(d, shadow);
    return { host, shadow, wrap, up, down, upN: up.lastElementChild as HTMLElement, downN: down.lastElementChild as HTMLElement, tip, tipText: tip.firstElementChild as HTMLElement, extra };
}

const HOST_STYLE = `display:inline-flex;position:relative;width:${HOST_W}px;min-width:${HOST_W}px;max-width:${HOST_W}px;height:${HOST_H}px;flex:0 0 ${HOST_W}px;vertical-align:middle`;

/** A count in at most 4 characters: 0..999, 1.2k, 12k, 123k, 1.2M, 12M, 1.2B. */
export function compactCount(n: number): string {
    const a = Math.max(0, Math.floor(Number(n) || 0));
    if (a < 1000) return String(a);
    const fmt = (v: number, u: string) => (v < 10 ? (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.floor(v))) + u;
    if (a < 1e6) return fmt(a / 1e3, 'k');
    if (a < 1e9) return fmt(a / 1e6, 'M');
    return fmt(Math.min(a / 1e9, 999), 'B');
}

export type PageTheme = 'light' | 'dark' | 'dim';

/** The page's theme from its own background (X: dim rgb(21,32,43), lights out #000), not the system's. */
export function pageTheme(d: Document): PageTheme {
    const win = d.defaultView;
    if (!win || typeof win.getComputedStyle !== 'function') return 'light';
    for (const e of [d.body, d.documentElement]) {
        if (!e) continue;
        const m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?/.exec(win.getComputedStyle(e).backgroundColor || '');
        if (!m) continue;
        if (m[4] !== undefined && Number(m[4]) === 0) continue; // transparent: look further up
        const [r, g, b] = [m[1], m[2], m[3]].map((x) => Number(x) / 255);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum >= 0.4) return 'light';
        return lum > 0.06 ? 'dim' : 'dark';
    }
    // No background of its own: the system's scheme (what the page would show).
    try {
        if (typeof win.matchMedia === 'function' && win.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch {
        /* no media queries */
    }
    return 'light';
}

/** Is the page dark (dim or lights out)? */
export function pageIsDark(d: Document): boolean {
    return pageTheme(d) !== 'light';
}

export function applyTheme(host: Element, theme: PageTheme): void {
    host.setAttribute('data-lotus-theme', theme === 'light' ? 'light' : 'dark');
    if (theme === 'dim') host.setAttribute('data-lotus-dim', '');
    else host.removeAttribute('data-lotus-dim');
}
