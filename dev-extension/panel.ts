// SPDX-License-Identifier: MIT
// What the developer extension draws on the page beside the buttons: a
// small badge (it is on, how many items have buttons, what went wrong) and
// the panel of a simulated vote. DOM calls only, in a closed shadow root
// outside <body>, so neither the page nor the module's scan meets it.
import type { Part } from './script';

/** The element the badge and the panel are in. */
export const PANEL_TAG = 'lotus-dev-extension';

const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.badge,.panel{position:fixed;z-index:2147483647;font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#16181c}
.badge{left:12px;bottom:12px;max-width:min(420px,calc(100vw - 24px));padding:6px 12px;border:2px solid #b45309;border-radius:8px;background:#fff7e0;box-shadow:0 2px 10px rgba(0,0,0,.25)}
.badge b{color:#8a3d00}
.badge ul{margin:4px 0 0;padding:0 0 0 18px;color:#9f1d1d;max-height:30vh;overflow:auto}
.panel{right:12px;bottom:12px;width:min(440px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;border:2px solid #b45309;border-radius:10px;background:#fff;box-shadow:0 8px 32px rgba(0,0,0,.4)}
.sim{position:sticky;top:0;display:flex;gap:10px;align-items:center;padding:10px 14px;background:#ffd666;color:#3d2300;font-weight:700}
.sim span{flex:1}
.sim button{font:inherit;padding:2px 10px;border:1px solid #3d2300;border-radius:6px;background:#fff7e0;color:#3d2300;cursor:pointer}
.sim button:focus-visible{outline:3px solid #3d2300;outline-offset:1px}
.warn{margin:12px 14px 0;padding:9px 12px;border-left:5px solid #c01c1c;background:#fdecec;color:#7d1010;overflow-wrap:anywhere}
.warn b{display:block}
dl{display:grid;grid-template-columns:max-content 1fr;gap:7px 14px;margin:0;padding:12px 14px 14px}
dt{color:#5b6470}
dd{margin:0;min-width:0;overflow-wrap:anywhere}
.dir{font-weight:700}
.for{color:#067a45}
.against{color:#c01c1c}
code{font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;user-select:all}
.parts{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:2px 10px;margin-top:6px;padding-top:6px;border-top:1px solid #d9dde2}
.parts span{color:#5b6470}
a{color:#0b57d0}
`;

export interface Row {
    name: string;
    value: string | HTMLElement;
}

export interface VoteView {
    direction: 'for' | 'against';
    warnings: Array<{ title: string; text: string }>;
    rows: Row[];
}

type Child = Node | string;

export class Panel {
    private readonly host: HTMLElement;
    private readonly shadow: ShadowRoot;
    private badge: HTMLElement | null = null;
    private panel: HTMLElement | null = null;

    constructor(private readonly doc: Document) {
        this.host = doc.createElement(PANEL_TAG);
        this.shadow = this.host.attachShadow({ mode: 'closed' });
        const style = doc.createElement('style');
        style.textContent = CSS;
        this.shadow.append(style);
        doc.documentElement.append(this.host);
        doc.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.close();
        });
    }

    el(tag: string, cls = '', ...children: Child[]): HTMLElement {
        const e = this.doc.createElement(tag);
        if (cls) e.className = cls;
        e.append(...children);
        return e;
    }

    link(href: string): HTMLElement | string {
        if (!href.startsWith('https://')) return href;
        const a = this.el('a', '', href) as HTMLAnchorElement;
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
    }

    /** The bytes of the script, whole and piece by piece. */
    script(hex: string, parts: Part[]): HTMLElement {
        const table = this.el('div', 'parts');
        for (const p of parts) table.append(this.el('code', '', p.hex), this.el('span', '', p.what));
        return this.el('div', '', this.el('code', '', hex), table);
    }

    status(module: string, items: number, problems: string[]): void {
        const b = this.el('div', 'badge', this.el('b', '', 'Lotus developer extension'), ` · ${module} · ${items} ${items === 1 ? 'item' : 'items'} with buttons · votes are simulated`);
        if (problems.length) b.append(this.el('ul', '', ...problems.map((p) => this.el('li', '', p))));
        this.badge?.remove();
        this.badge = b;
        this.shadow.append(b);
        this.keepInPage();
    }

    /** Open the panel. What it gives back shows more in it as answers come, and does nothing once it is closed. */
    vote(v: VoteView): (v: VoteView) => void {
        this.close();
        const close = this.el('button', '', 'Close');
        close.addEventListener('click', () => this.close());
        const head = this.el('div', 'sim', this.el('span', '', 'SIMULATED VOTE: nothing is signed or sent'), close);
        const p = this.el('div', 'panel');
        const draw = (now: VoteView) => p.replaceChildren(...this.content(head, now));
        draw(v);
        p.setAttribute('role', 'dialog');
        p.setAttribute('aria-label', 'Simulated vote');
        this.panel = p;
        this.shadow.append(p);
        this.keepInPage();
        close.focus({ preventScroll: true });
        return (now) => {
            if (this.panel !== p) return;
            const focused = this.shadow.activeElement === close;
            draw(now);
            if (focused) close.focus({ preventScroll: true });
        };
    }

    private content(head: HTMLElement, v: VoteView): HTMLElement[] {
        const dir = v.direction === 'for' ? this.el('span', 'dir for', '▲ For') : this.el('span', 'dir against', '▼ Against');
        const rows = [{ name: 'Vote', value: dir }, ...v.rows].flatMap((r) => [this.el('dt', '', r.name), this.el('dd', '', r.value)]);
        return [
            head,
            ...v.warnings.map((w) => this.el('div', 'warn', this.el('b', '', w.title), w.text)),
            this.el('dl', '', ...rows),
        ];
    }

    close(): void {
        this.panel?.remove();
        this.panel = null;
    }

    /** Some pages replace the whole document's content. */
    private keepInPage(): void {
        if (!this.host.isConnected) this.doc.documentElement.append(this.host);
    }
}
