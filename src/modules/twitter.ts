// SPDX-License-Identifier: MIT
// X (x.com; twitter.com redirects there): posts and profiles.
//
// X serves two markups: with data-testid attributes (signed in) and
// without (signed out, seen 2026-11). Ids come from the address of the
// post's own link (/<handle>/status/<number>): the handle, in lower case,
// is the RANK profile, the number the RANK post (8 bytes in the vote).
// Selectors go from the most specific to the most general, so a change of
// X's markup usually costs a fallback, not the feature; the fixtures of
// test/fixtures/twitter say when.
import type { Found, SiteModule } from 'lotus-site-sdk';

export const RESERVED = new Set([
    'home', 'explore', 'search', 'i', 'settings', 'notifications', 'messages', 'compose', 'login', 'logout', 'account', 'tos',
    'privacy', 'jobs', 'premium', 'communities', 'lists', 'bookmarks', 'hashtag', 'intent', 'share', 'download', 'about',
]);

export const SEL = {
    post: 'article[data-testid="tweet"], article',
    postLink: 'a[href*="/status/"]',
    actions: 'div[role="group"]',
    userName: '[data-testid="UserName"]',
    /** A post's header (signed in): its author's name and handle links and its date link. */
    postHeader: '[data-testid="User-Name"]',
    /** What a post holds that is not the post: a quoted post or a card (signed in), the text (signed in; signed out: the div with a lang). */
    notThePost: 'div[role="link"], [data-testid="tweetText"], div[lang]',
    profileHeader: '[data-testid="UserProfileHeader_Items"], [data-testid="UserDescription"]',
    primary: '[data-testid="primaryColumn"], main',
};

/** The hosts a link to a post may name; site-relative links are x.com's own. */
const X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'mobile.twitter.com']);

const STATUS_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:$|[/?#])/;
const PERMALINK_RE = /^\/[A-Za-z0-9_]{1,15}\/status\/\d{1,20}\/?$/;
const PROFILE_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/?$/;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

/** The path of a link to X (https, an X host, or site-relative), else ''. */
function pathOf(a: Element): string {
    const href = a.getAttribute('href') || '';
    // X's links are site-relative ("/handle/status/1"): no URL object for those.
    if (href.charCodeAt(0) === 47 && href.charCodeAt(1) !== 47) {
        const cut = href.search(/[?#]/);
        return cut < 0 ? href : href.slice(0, cut);
    }
    try {
        const u = new URL(href, 'https://x.com');
        return u.protocol === 'https:' && X_HOSTS.has(u.hostname) ? u.pathname : '';
    } catch {
        return '';
    }
}

/** Is `el` part of something in the post that is not the post: another article inside it, a quoted post, a card, the text? */
function foreign(article: Element, el: Element): boolean {
    if (el.closest('article') !== article) return true;
    const box = el.closest(SEL.notThePost);
    return !!box && article.contains(box);
}

/** The handle of a profile link ("/<handle>"), in lower case, or null. */
function handleOf(a: Element): string | null {
    const m = PROFILE_PATH_RE.exec(pathOf(a));
    return m && !RESERVED.has(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
}

/** What isolates a quoted post from the post: an article inside it, or a quote box. */
const ISOLATED_SEL = 'article, div[role="link"]';

function isolated(article: Element, el: Element): boolean {
    const iso = el.parentElement?.closest(ISOLATED_SEL);
    return !!iso && iso !== article && article.contains(iso);
}

/** The post's own status links (outside quotes, cards, the text and nested articles), by "handle/id". */
function ownPosts(article: Element): Map<string, Element[]> {
    const posts = new Map<string, Element[]>();
    for (const a of article.querySelectorAll(SEL.postLink)) {
        if (foreign(article, a)) continue;
        const m = STATUS_RE.exec(pathOf(a));
        if (!m) continue;
        const key = `${m[1].toLowerCase()}/${m[2]}`;
        const list = posts.get(key);
        if (list) list.push(a);
        else posts.set(key, [a]);
    }
    return posts;
}

/**
 * Signed in (X's post headers, data-testid User-Name, in the article): the
 * post's own link, by one rule that fails closed. Exactly one header
 * outside isolated quotes (an article inside the post, a div[role=link]
 * box); the post's own links of ONE post, of that header's handle; its date
 * link inside that header, or the article is the main post of a post's
 * page and the post is the address's (`mainOfPage`). Anything else: null.
 */
function signedInLink(article: Element, headers: Element[], mainOfPage: { id: string } | null): { handle: string; id: string; link: Element } | null {
    const mine = headers.filter((h) => !isolated(article, h));
    if (mine.length !== 1) return null;
    const header = mine[0];
    let author: string | null = null;
    for (const a of header.querySelectorAll('a[href]')) {
        author = handleOf(a);
        if (author) break;
    }
    if (!author) return null;
    const posts = ownPosts(article);
    if (posts.size !== 1) return null;
    const [[key, links]] = [...posts];
    const [handle, id] = key.split('/');
    if (handle !== author) return null;
    const dated = links.filter((a) => PERMALINK_RE.test(pathOf(a)));
    const link = dated.find((a) => a.querySelector('time')) || dated[0];
    if (!link) return null;
    if (!header.contains(link) && !(mainOfPage && mainOfPage.id === id)) return null;
    return { handle, id, link };
}

/**
 * Signed out (no post header): only the main post of a post's page, its
 * target from the ADDRESS, the article verified as that post by its own
 * date link (the exact address of the post). No button anywhere else
 * signed out (timelines, profiles, replies).
 */
function signedOutLink(article: Element, page: { handle: string | null; id: string } | null, main: boolean): { handle: string; id: string; link: Element } | null {
    if (!page || !main) return null;
    // One post of its own, the address's, by a handle that is not one of X's own pages.
    const posts = ownPosts(article);
    if (posts.size !== 1) return null;
    const [[key, links]] = [...posts];
    const [handle, id] = key.split('/');
    if (id !== page.id || RESERVED.has(handle) || (page.handle !== null && handle !== page.handle)) return null;
    const link = links.find((a) => PERMALINK_RE.test(pathOf(a)));
    return link ? { handle, id, link } : null;
}

/** The post of a post's page address (/<handle>/status/<id>); handle null for /i/status/<id> and /i/web/status/<id>. */
function postOfUrl(url: URL): { handle: string | null; id: string } | null {
    const web = /^\/i\/web\/status\/(\d{1,20})(?:$|[/?#])/.exec(url.pathname);
    if (web) return { handle: null, id: web[1] };
    const m = STATUS_RE.exec(url.pathname);
    if (!m) return null;
    const h = m[1].toLowerCase();
    return { handle: RESERVED.has(h) ? null : h, id: m[2] };
}

/** The profile a page is about, from its address: /<handle>[/with_replies|media|highlights|…]. */
export function profileOfUrl(url: URL): string | null {
    const m = /^\/([A-Za-z0-9_]{1,15})(?:\/(?:with_replies|media|highlights|articles|superfollows))?\/?$/.exec(url.pathname);
    if (!m || RESERVED.has(m[1].toLowerCase())) return null;
    return m[1].toLowerCase();
}

/**
 * The post an article is (its own link, its actions bar or the date link as
 * the anchor), or null. Signed in, by X's post header (signedInLink); signed
 * out, only the main post of a post's page, by its address (signedOutLink).
 * On a post's page the main post (tabindex -1 signed in; signed out, the
 * first post) must be the address's post, and a post with the address's id
 * must be of the address's handle.
 */
export function postOf(article: Element, url?: URL): Found | null {
    // Keep the outermost article (a quoted post is not a post of its own here).
    if (article.parentElement?.closest('article')) return null;
    const page = url ? postOfUrl(url) : null;
    // The main post of a post's page: marked (tabindex -1, signed in), else (signed out) the first post.
    const doc = article.ownerDocument;
    const main = !!page && (article.getAttribute('tabindex') === '-1' || (!doc.querySelector('article[tabindex="-1"]') && doc.querySelector('article') === article));
    const headers = [...article.querySelectorAll(SEL.postHeader)];
    const own = headers.length ? signedInLink(article, headers, main ? page : null) : signedOutLink(article, page, main);
    if (!own) return null;
    if (page) {
        const sameHandle = page.handle === null || page.handle === own.handle;
        if (main && (own.id !== page.id || !sameHandle)) return null;
        if (own.id === page.id && !sameHandle) return null;
    }
    const group = [...article.querySelectorAll(SEL.actions)].find((g) => !foreign(article, g));
    let anchor: Element;
    let place: Found['place'];
    if (group) {
        anchor = group;
        place = 'append';
    } else {
        // Signed-out markup: next to the date link.
        anchor = own.link.parentElement || own.link;
        place = 'after';
    }
    return {
        kind: 'post',
        target: { platform: 'twitter', profile: own.handle, post: own.id },
        anchor,
        place,
        container: article,
        label: `@${own.handle} · post ${own.id}`,
    };
}

/** The profile of a profile page: only when the page shows that profile, by X's signed-in profile header. */
function profileItem(d: Document, url: URL): Found | null {
    const handle = profileOfUrl(url);
    if (!handle || !HANDLE_RE.test(handle) || typeof d.querySelector !== 'function') return null;
    const nameBox = d.querySelector(SEL.userName);
    const header = d.querySelector(SEL.profileHeader);
    if (!(nameBox || header)) return null;
    const primary = d.querySelector(SEL.primary);
    const anchor = nameBox || (primary && primary.querySelector('h2')) || primary;
    if (!anchor) return null;
    return {
        kind: 'profile',
        target: { platform: 'twitter', profile: handle },
        anchor,
        place: nameBox ? 'append' : 'after',
        container: anchor,
        label: `@${handle} (profile)`,
    };
}

export const twitter: SiteModule = {
    id: 'twitter',
    label: 'X (Twitter)',
    platform: 'twitter',
    // twitter.com, mobile.twitter.com and mobile.x.com redirect to x.com.
    origins: ['https://x.com'],
    matches: ['https://x.com/*'],
    itemSelector: 'article',

    scan(root: ParentNode, url: URL): Found[] {
        const out: Found[] = [];
        const articles = new Set<Element>();
        if (root instanceof Element && root.matches('article')) articles.add(root);
        for (const a of root.querySelectorAll('article')) articles.add(a);
        for (const article of articles) {
            const f = postOf(article, url);
            if (f) out.push(f);
        }
        const doc = (root as Node).ownerDocument || (root as Document);
        if (doc && typeof (doc as Document).querySelector === 'function') {
            const p = profileItem(doc as Document, url);
            if (p) out.push(p);
        }
        return out;
    },

    scanItem(el: Element, url: URL): Found | null {
        return el.matches('article') ? postOf(el, url) : null;
    },

    scanPage(doc: Document, url: URL): Found[] {
        const p = profileItem(doc, url);
        return p ? [p] : [];
    },
};
