// SPDX-License-Identifier: MIT
// The item a button stands on, looked up again at the moment of a click,
// and the address of that item.
//
// A site can put another post into an element that already has a button.
// The button then still names the first post. The module is asked again,
// and the panel says so when the two are not the same.
import type { ButtonModule, Shown } from './adapter';
import { networkOf } from './networks';
import { HOST_ATTR } from './runtime/content/view';
import { keyOf, type Target } from './scores';

export type Now =
    | { state: 'same'; found: Shown }
    | { state: 'changed'; found: Shown }
    /** The module finds no item where the button is. */
    | { state: 'gone' };

/** Is the button where this item's button goes? In a list without a box around each item, the container holds the neighbours' too. */
function standsAt(f: Shown, host: Element): boolean {
    if (f.place !== 'after') return host.parentElement === f.anchor;
    let e = host.previousElementSibling;
    while (e?.hasAttribute(HOST_ATTR)) e = e.previousElementSibling;
    return e === f.anchor;
}

/** What the module finds now where the button `host`, drawn for `key`, stands. */
export function itemNow(mod: ButtonModule, doc: Document, url: URL, host: Element, key: string): Now {
    const found = mod.scan(doc, url);
    const same = found.find((f) => keyOf(f.target) === key && f.container.contains(host));
    if (same) return { state: 'same', found: same };
    const other = found.find((f) => standsAt(f, host));
    return other ? { state: 'changed', found: other } : { state: 'gone' };
}

/** The public address the ids alone give, or ''. STOPGAP: see networks.ts. */
export function linkFromIds(target: Target): string {
    if (target.platform === 'entity') {
        if (target.key.startsWith('wd:')) return `https://www.wikidata.org/wiki/${target.key.slice(3)}`;
        return target.key.startsWith('dns:') ? `https://${target.key.slice(4)}/` : '';
    }
    const n = networkOf(target.platform);
    return n?.link && n.profile.test(target.profile) ? n.link(target.profile, target.post) : '';
}
