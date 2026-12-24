// SPDX-License-Identifier: MIT
// The item a button stands on, looked up again at the moment of a click,
// and the address of that item.
//
// A site can put another post into an element that already has a button.
// The button then still names the first post. The module is asked again,
// and the panel says so when the two are not the same.
import type { Found, SiteModule } from 'lotus-site-sdk';
import { networkOf } from './networks';
import { keyOf, type Target } from './scores';

export type Now =
    | { state: 'same'; found: Found }
    | { state: 'changed'; found: Found }
    /** The module finds no item where the button is. */
    | { state: 'gone' };

/** Does this item hold the button (inside its container, or beside its anchor)? */
function holds(f: Found, host: Element): boolean {
    if (f.container.contains(host)) return true;
    if (f.place !== 'after') return false;
    for (let e = f.anchor.nextElementSibling; e; e = e.nextElementSibling) if (e === host) return true;
    return false;
}

/** What the module finds now where the button `host`, drawn for `key`, stands. */
export function itemNow(mod: SiteModule, doc: Document, url: URL, host: Element, key: string): Now {
    const here = mod.scan(doc, url).filter((f) => holds(f, host));
    if (!here.length) return { state: 'gone' };
    const same = here.find((f) => keyOf(f.target) === key);
    if (same) return { state: 'same', found: same };
    // The innermost item, when one holds another.
    return { state: 'changed', found: here.reduce((a, b) => (a.container.contains(b.container) ? b : a)) };
}

/** Is the number or the key in one of these parts of an address: the whole part, or inside it ("entry-123.html"), never a piece of a longer one? */
function inside(parts: readonly string[], id: string): boolean {
    const whole = new RegExp(`(?<![\\p{L}\\p{N}])${id.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu');
    return !!id && parts.some((p) => whole.test(p));
}

/** Is one of these parts the name: all of it ("@name" too), as a name can be any word of an address? */
const named = (parts: readonly string[], name: string): boolean => !!name && parts.some((p) => p.replace(/^[@~]/, '').toLowerCase() === name.toLowerCase());

/** What an address holds of a target: its post, its profile. */
function idsIn(address: string, t: Target): { post: boolean; profile: boolean } {
    const u = new URL(address);
    if (u.protocol !== 'https:') return { post: false, profile: false };
    const path = u.pathname.split('/').filter(Boolean);
    // (in a content script of Firefox, searchParams.values() is not iterable; searchParams is)
    const query = [...u.searchParams].map(([, v]) => v);
    const labels = u.hostname.split('.');
    const blog = labels.length > 2 ? [labels[0]] : []; // <name>.example.com
    if (t.platform === 'entity') return { post: true, profile: inside([...path, ...query], t.key.slice(t.key.indexOf(':') + 1)) };
    if (t.post !== undefined) return { post: inside([...path, ...query], t.post), profile: named([...blog, ...path, ...query], t.profile) };
    // A profile's own address ends with it: what goes on from there is one of its posts.
    return { post: true, profile: named([...(path.length ? [path[path.length - 1]] : blog), ...query], t.profile) };
}

/** The address of a link of the page, or ''. */
function hrefOf(a: Element | null | undefined, page: URL): string {
    try {
        return a ? new URL(a.getAttribute('href') || '', page).href : '';
    } catch {
        return '';
    }
}

/**
 * The link of the item on the page. A link that may lead to another item is
 * not shown: `href` is then '', and `note` says why.
 *
 * It holds the profile and the post. Of several, it is the one the button
 * stands at, or the one all others go on from (…/status/1 of …/status/1/photo/1).
 * An address can leave the profile out, or name it otherwise (t.me/<name>/<n>):
 * then only the link the button stands at is taken, and `note` says it.
 */
export function linkOnPage(f: Found, page: URL): { href: string; note: string } {
    const t = f.target;
    const both = (address: string) => {
        const has = idsIn(address, t);
        return has.post && has.profile;
    };
    const what = t.platform === 'entity' ? 'its key' : t.post === undefined ? 'its profile, at the end of the address' : 'both its profile and its post';
    if (t.platform === 'entity' && both(page.href)) return { href: page.href, note: '' };
    const links = [...new Set([...f.container.querySelectorAll('a[href]')].map((a) => hrefOf(a, page)).filter(Boolean))].filter(both);
    const own = hrefOf(f.anchor.closest('a[href]'), page);
    if (links.includes(own)) return { href: own, note: '' };
    const base = links.find((l) => links.every((x) => x === l || x.startsWith(`${l.replace(/\/$/, '')}/`) || x.startsWith(`${l}?`) || x.startsWith(`${l}#`)));
    if (base) return { href: base, note: '' };
    if (links.length) return { href: '', note: `none shown: ${links.length} links of this item hold ${what}, and they lead to different pages: ${links.slice(0, 3).join(' , ')}` };
    if (own && idsIn(own, t).post && t.platform !== 'entity' && t.post !== undefined) return { href: own, note: 'This is the link the button stands at. It holds the post and does not hold the profile: open it, and compare.' };
    if (both(page.href)) return { href: page.href, note: '' };
    return { href: '', note: `none shown: no link of this item holds ${what}, nor does the address of this page` };
}

/** The public address the ids alone give, or ''. TEMPORARY: see networks.ts. */
export function linkFromIds(target: Found['target']): string {
    if (target.platform === 'entity') {
        if (target.key.startsWith('wd:')) return `https://www.wikidata.org/wiki/${target.key.slice(3)}`;
        return target.key.startsWith('dns:') ? `https://${target.key.slice(4)}/` : '';
    }
    const n = networkOf(target.platform);
    return n?.link && n.profile.test(target.profile) ? n.link(target.profile, target.post) : '';
}
