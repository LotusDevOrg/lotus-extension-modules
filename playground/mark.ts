// SPDX-License-Identifier: MIT
import { keyOf, type Item } from '../harness/check';

/**
 * The playground's mark for one item, where the extension would put its
 * button. The item's container has a dashed outline, the link whose address a
 * vote is on a full one, and the author's link a dotted one.
 */
export function mark(doc: Document, f: Item, n: number): HTMLElement {
    const m = doc.createElement('span');
    m.setAttribute('data-lotus-playground', String(n));
    m.textContent = `▲▼ ${n}`;
    m.title = `${f.kind} ${keyOf(f)} (${f.place})`;
    m.style.cssText =
        'all:initial;display:inline-block;margin:0 4px;padding:1px 6px;border:2px solid #111;border-radius:10px;background:#ffd400;color:#111;font:bold 12px/16px system-ui,sans-serif;vertical-align:middle;';
    if (f.place === 'append') f.anchor.append(m);
    else if (f.place === 'prepend') f.anchor.prepend(m);
    else f.anchor.after(m);
    const outline = (el: Element | undefined, style: string) => {
        if (el) (el as HTMLElement).style.outline = style;
    };
    outline(f.container, '2px dashed #d08000');
    outline(f.authorElement, '2px dotted #0a7d33');
    outline(f.linkElement, '3px solid #0b57d0');
    return m;
}
