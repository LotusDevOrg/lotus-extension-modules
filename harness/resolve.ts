// SPDX-License-Identifier: MIT
// STOPGAP: it stands in for the extension's own resolver, the one reference for
// what an address is on each network. Do not add a network here.
//
// From a link of the page to what a vote is on, as the extension does it. A
// module never says what a vote is on: it points at the link. Strict on
// purpose: nothing of an address is repaired, and any doubt is "no target",
// so no button. An address of a network never gives an entity (harness/entity.ts).
import { entityKey } from './entity';
import { SITES } from './networks.mjs';

/** A part of a target the address states and the site does not check: x.com/<anyone>/status/<number> opens the post whatever the name. */
export type Claimed = 'profile' | 'post';

export interface Target {
    /** The RANK platform of the vote, or 'entity'. */
    platform: string;
    kind: 'post' | 'profile' | 'message' | 'entity';
    /** The profile; for an entity, its key ("wd:Q243"). */
    profile: string;
    post?: string;
    claimed: readonly Claimed[];
}

const MAX_ADDRESS = 2048;
const MAX_ID = 2n ** 64n - 1n;

/** The host and the parts of the path of an https address, or null: no user, port, percent sign, empty or dot part. */
export function readAddress(address: string): { host: string; path: string[] } | null {
    if (address.length > MAX_ADDRESS || !/^[!-~]+$/.test(address) || address.includes('\\')) return null;
    const m = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(address);
    if (!m || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(m[1])) return null;
    const path = m[2].split('/').slice(1);
    if (path.at(-1) === '') path.pop(); // one slash at the end
    if (path.some((p) => p === '' || p === '.' || p === '..' || p.includes('%'))) return null;
    return { host: m[1].toLowerCase(), path };
}

/** A number of at most 8 bytes, written one way: no leading zero, not 0. */
function numeric(id: string | undefined): id is string {
    return id !== undefined && /^[1-9][0-9]{0,19}$/.test(id) && BigInt(id) <= MAX_ID;
}

// ── X ────────────────────────────────────────────────────────────────────
const X_PAGES = new Set([
    '404', 'about', 'account', 'adspolicy', 'api_rules', 'apirules', 'applications', 'apps', 'blog', 'bookmarks', 'communities', 'compose', 'direct_messages',
    'download', 'downloads', 'explore', 'faq', 'favorites', 'followers', 'following', 'goodies', 'hashtag', 'help', 'home', 'i', 'intent', 'jobs', 'lists',
    'login', 'logo', 'logout', 'mentions', 'messages', 'newtwitter', 'notifications', 'oauth', 'personalization', 'places', 'premium', 'privacy', 'pw_rst',
    'rules', 'search', 'session', 'sessions', 'settings', 'share', 'signup', 'subscription', 'terms', 'tos', 'transparency', 'tvlogin', 'tweetbutton',
    'webview', 'welcome', 'who_to_follow',
]);

function x(address: string): Target | null {
    const at = readAddress(address);
    if (!at || !SITES.twitter.includes(at.host)) return null;
    const [name, status, id] = at.path;
    const profile = (name ?? '').toLowerCase();
    if (!/^[a-z0-9_]{1,15}$/.test(profile) || X_PAGES.has(profile)) return null;
    if (at.path.length === 1) return { platform: 'twitter', kind: 'profile', profile, claimed: [] };
    if (status !== 'status' || !numeric(id)) return null;
    return { platform: 'twitter', kind: 'post', profile, post: id, claimed: ['profile'] };
}

// ── Telegram ─────────────────────────────────────────────────────────────
/** A channel's number is ten digits; its chat id is "-100" and the number. */
const CHANNEL = /^[1-9][0-9]{9}$/;

function telegram(address: string, idElement: Element | null): Target | null {
    const at = readAddress(address);
    if (!at || !SITES.telegram.includes(at.host)) return null;
    // ?comment=<n>: a comment on the message. It is in another chat, whose number is not in the link.
    if (new URL(address).searchParams.has('comment')) return null;
    const message = (channel: string, post: string): Target => ({ platform: 'telegram', kind: 'message', profile: `-100${channel}`, post, claimed: [] });
    if (at.path.length === 3 && at.path[0] === 'c' && CHANNEL.test(at.path[1]) && numeric(at.path[2])) return message(at.path[1], at.path[2]);
    // t.me/<name>/<n> or t.me/s/<name>/<n>: the name can change hands. The page has the channel's number in the
    // data-view of a message, and it counts for that message only: the one the link names.
    const path = at.path[0] === 's' ? at.path.slice(1) : at.path;
    const [name, post] = path;
    if (path.length !== 2 || !idElement || !numeric(post) || !/^[a-z][a-z0-9_]{3,31}$/i.test(name)) return null;
    if ((idElement.getAttribute('data-post') ?? '').toLowerCase() !== `${name.toLowerCase()}/${post}`) return null;
    let view: unknown;
    try {
        view = JSON.parse(atob((idElement.getAttribute('data-view') ?? '').replace(/-/g, '+').replace(/_/g, '/')));
    } catch {
        return null;
    }
    if (typeof view !== 'object' || view === null) return null;
    const { c, p } = view as { c?: unknown; p?: unknown };
    if (typeof c !== 'number' || String(p) !== post || !CHANNEL.test(String(-c))) return null;
    return message(String(-c), post);
}

/** The address of a link, absolute: its href as written, or completed with the address of the page when it is site-relative. */
export function addressOf(link: Element, page: URL): string | null {
    const href = link.getAttribute('href');
    if (!href) return null;
    if (href.startsWith('//')) return `${page.protocol}${href}`;
    return href.startsWith('/') ? page.origin + href : href;
}

/** What a vote on this link is on, or null. `idElement`: Found.idElement, for the networks that have one. */
export function targetOf(platform: string, address: string | null, idElement: Element | null = null): Target | null {
    if (!address) return null;
    if (platform === 'twitter') return x(address);
    if (platform === 'telegram') return telegram(address, idElement);
    // A page's own link to its Wikidata item. The address of a website is never one here: voting on a whole site is a choice of its own.
    if (platform === 'entity') {
        const of = entityKey(address);
        return of?.scheme === 'wd' ? { platform, kind: 'entity', profile: of.key, claimed: [] } : null;
    }
    return null;
}
