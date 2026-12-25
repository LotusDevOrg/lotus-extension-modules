// SPDX-License-Identifier: MIT
// X (x.com; twitter.com redirects there): posts and profiles.
//
// X serves two markups: with data-testid attributes (signed in) and
// without (signed out, seen 2026-11). The module finds the post's own link
// (/<handle>/status/<number>) and its author's; the extension reads the vote's
// target from them.
// Selectors go from the most specific to the most general, so a change of
// X's markup usually costs a fallback, not the feature; the fixtures of
// test/fixtures/twitter say when.
import { SDK_VERSION, type Found, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';

/** X's own pages: the first part of their address is no handle. */
const RESERVED = [
    '404', 'about', 'account', 'adspolicy', 'api_rules', 'apirules', 'applications', 'apps', 'blog', 'bookmarks', 'communities', 'compose',
    'direct_messages', 'download', 'downloads', 'explore', 'faq', 'favorites', 'followers', 'following', 'goodies', 'hashtag', 'help',
    'home', 'i', 'intent', 'jobs', 'lists', 'login', 'logo', 'logout', 'mentions', 'messages', 'newtwitter', 'notifications', 'oauth',
    'personalization', 'places', 'premium', 'privacy', 'pw_rst', 'rules', 'search', 'session', 'sessions', 'settings', 'share', 'signup',
    'subscription', 'terms', 'tos', 'transparency', 'tvlogin', 'tweetbutton', 'webview', 'welcome', 'who_to_follow',
] as const;

function reserved(name: string): boolean {
    return RESERVED.some((r) => r === name);
}

export const SEL = {
    post: 'article[data-testid="tweet"], article',
    postLink: 'a[href*="/status/"]',
    actionBar: 'div[role="group"]',
    userName: '[data-testid="UserName"]',
    /** A post's header (signed in): its author's name and handle links and its date link. */
    postHeader: '[data-testid="User-Name"]',
    /** What a post holds that is not the post: a quoted post or a card (signed in), the text (signed in; signed out: the div with a lang). */
    notThePost: 'div[role="link"], [data-testid="tweetText"], div[lang]',
    profileHeader: '[data-testid="UserProfileHeader_Items"], [data-testid="UserDescription"]',
    primary: '[data-testid="primaryColumn"], main',
} as const;

/** The hosts a link to a post may name; site-relative links are x.com's own. */
const X_HOSTS = ['x.com', 'www.x.com', 'twitter.com', 'mobile.twitter.com'] as const;

const STATUS_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:\/[A-Za-z0-9_]+)*\/?$/;
const PERMALINK_RE = /^\/[A-Za-z0-9_]{1,15}\/status\/\d{1,20}\/?$/;
const PROFILE_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/?$/;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

/** The path of a link to X (https, an X host, or site-relative), else ''. */
function pathOf(a: PageElement): string {
    const href = a.getAttribute('href') || '';
    // X's links are site-relative ("/handle/status/1"): no URL object for those.
    if (href.charCodeAt(0) === 47 && href.charCodeAt(1) !== 47) {
        const cut = href.search(/[?#]/);
        return cut < 0 ? href : href.slice(0, cut);
    }
    try {
        const u = new URL(href, 'https://x.com');
        return u.protocol === 'https:' && X_HOSTS.some((h) => h === u.hostname) ? u.pathname : '';
    } catch {
        return '';
    }
}

/** Is a link another site's? Not when it is X's, however its host is written, nor when it is unclear. */
function otherSite(a: PageElement): boolean {
    try {
        return !/(?:^|\.)(?:x|twitter)\.com\.*$/.test(new URL(a.getAttribute('href') || '').hostname);
    } catch {
        return false;
    }
}

/** Is `el` part of something in the post that is not the post: another article inside it, a quoted post, a card, the text? */
function foreign(article: PageElement, el: PageElement): boolean {
    if (el.closest('article') !== article) return true;
    const box = el.closest(SEL.notThePost);
    return !!box && article.contains(box);
}

/** The handle of a profile link ("/<handle>"), in lower case, or null. */
function handleOf(a: PageElement): string | null {
    const m = PROFILE_PATH_RE.exec(pathOf(a));
    return m && !reserved(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
}

/** What isolates a quoted post from the post: an article inside it, or a quote box. */
const ISOLATED_SEL = 'article, div[role="link"]';

function isolated(article: PageElement, el: PageElement): boolean {
    const iso = el.parentElement?.closest(ISOLATED_SEL);
    return !!iso && iso !== article && article.contains(iso);
}

/**
 * The post's own status links (outside quotes, cards, the text and nested
 * articles), by "handle/id". A status link of X without a target (no author, an
 * id out of range, a port ...) counts as another post.
 */
function ownPosts(article: PageElement): Map<string, PageElement[]> {
    const posts = new Map<string, PageElement[]>();
    for (const a of article.querySelectorAll(SEL.postLink)) {
        if (foreign(article, a)) continue;
        const m = STATUS_RE.exec(pathOf(a));
        if (!m && otherSite(a)) continue;
        const key = m ? `${m[1].toLowerCase()}/${m[2]}` : `?${a.getAttribute('href')}`;
        posts.set(key, [...(posts.get(key) ?? []), a]);
    }
    return posts;
}

/** The post's own date link, what it says, and the link of its author. */
interface Own {
    handle: string;
    id: string;
    dateLink: PageElement;
    authorLink?: PageElement;
}

/**
 * Signed in (X's post headers, data-testid User-Name, in the article): the
 * post's own link, by one rule that fails closed. Exactly one header
 * outside isolated quotes (an article inside the post, a div[role=link]
 * box); the post's own links of ONE post, of that header's handle; its date
 * link inside that header, or the article is the main post of a post's
 * page and the post is the address's (`mainOfPage`). Anything else: null.
 */
function signedInLink(article: PageElement, headers: PageElement[], mainOfPage: { id: string } | null): Own | null {
    const mine = headers.filter((h) => !isolated(article, h));
    if (mine.length !== 1) return null;
    const header = mine[0];
    const authorLink = header.querySelectorAll('a[href]').find((a) => handleOf(a));
    if (!authorLink) return null;
    const posts = ownPosts(article);
    if (posts.size !== 1) return null;
    const [[key, links]] = [...posts];
    const [handle, id] = key.split('/');
    if (handle !== handleOf(authorLink)) return null;
    const dated = links.filter((a) => PERMALINK_RE.test(pathOf(a)));
    const link = dated.find((a) => a.querySelector('time')) || dated[0];
    if (!link) return null;
    if (!header.contains(link) && !(mainOfPage && mainOfPage.id === id)) return null;
    return { handle, id, dateLink: link, authorLink };
}

/**
 * Signed out (no post header): only the main post of a post's page, its
 * target from the ADDRESS, the article verified as that post by its own
 * date link (the exact address of the post). No button anywhere else
 * signed out (timelines, profiles, replies).
 */
function signedOutLink(article: PageElement, page: { handle: string | null; id: string } | null, main: boolean): Own | null {
    if (!page || !main) return null;
    // One post of its own, the address's, by a handle that is not one of X's own pages.
    const posts = ownPosts(article);
    if (posts.size !== 1) return null;
    const [[key, links]] = [...posts];
    const [handle, id] = key.split('/');
    if (id !== page.id || reserved(handle) || (page.handle !== null && handle !== page.handle)) return null;
    const link = links.find((a) => PERMALINK_RE.test(pathOf(a)));
    if (!link) return null;
    const authorLink = article.querySelectorAll('a[href]').find((a) => !foreign(article, a) && handleOf(a) === handle);
    return { handle, id, dateLink: link, authorLink };
}

/** The post of a post's page address (/<handle>/status/<id>); handle null for /i/status/<id> and /i/web/status/<id>. */
function postOfUrl(url: URL): { handle: string | null; id: string } | null {
    const web = /^\/i\/web\/status\/(\d{1,20})(?:$|[/?#])/.exec(url.pathname);
    if (web) return { handle: null, id: web[1] };
    const m = STATUS_RE.exec(url.pathname);
    if (!m) return null;
    const h = m[1].toLowerCase();
    return { handle: reserved(h) ? null : h, id: m[2] };
}

/** The profile a page is about, from its address: /<handle>[/with_replies|media|highlights|…]. */
export function profileOfUrl(url: URL): string | null {
    const m = /^\/([A-Za-z0-9_]{1,15})(?:\/(?:with_replies|media|highlights|articles|superfollows))?\/?$/.exec(url.pathname);
    if (!m || reserved(m[1].toLowerCase())) return null;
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
export function postOf(article: PageElement, whole: Page, url?: URL): Found | null {
    // Keep the outermost article (a quoted post is not a post of its own here).
    if (article.parentElement?.closest('article')) return null;
    const page = url ? postOfUrl(url) : null;
    // The main post of a post's page: marked (tabindex -1, signed in), else (signed out) the first post.
    const main = !!page && (article.getAttribute('tabindex') === '-1' || (!whole.querySelector('article[tabindex="-1"]') && whole.querySelector('article') === article));
    const headers = [...article.querySelectorAll(SEL.postHeader)];
    const own = headers.length ? signedInLink(article, headers, main ? page : null) : signedOutLink(article, page, main);
    if (!own) return null;
    if (page) {
        const sameHandle = page.handle === null || page.handle === own.handle;
        if (main && (own.id !== page.id || !sameHandle)) return null;
        if (own.id === page.id && !sameHandle) return null;
    }
    const group = [...article.querySelectorAll(SEL.actionBar)].find((g) => !foreign(article, g));
    let anchor: PageElement;
    let place: Found['place'];
    if (group) {
        anchor = group;
        place = 'append';
    } else {
        // Signed-out markup: next to the date link, and inside the article.
        const part = own.dateLink.parentElement;
        anchor = part && part !== article ? part : own.dateLink;
        place = 'after';
    }
    return {
        kind: 'post',
        link: own.dateLink,
        ...(own.authorLink ? { authorLink: own.authorLink } : {}),
        anchor,
        place,
        container: article,
    };
}

/**
 * The profile of a profile page: only when the page shows that profile, by
 * X's signed-in profile header. Its link: any link of the column to the
 * profile the address names (X's own tab "Posts", the author of one of its
 * posts).
 */
function profileItem(page: Page, url: URL): Found | null {
    const handle = profileOfUrl(url);
    if (!handle || !HANDLE_RE.test(handle)) return null;
    const nameBox = page.querySelector(SEL.userName);
    const header = page.querySelector(SEL.profileHeader);
    if (!(nameBox || header)) return null;
    const primary = page.querySelector(SEL.primary);
    const link = primary?.querySelectorAll('a[href]').find((a) => handleOf(a) === handle);
    const anchor = nameBox || primary?.querySelector('h2');
    if (!primary || !link || !anchor) return null;
    return { kind: 'profile', link, anchor, place: nameBox ? 'append' : 'after', container: primary };
}

export const twitter: SiteModule = {
    sdk: SDK_VERSION,
    id: 'twitter',
    label: 'X (Twitter)',
    platform: 'twitter',
    // twitter.com, mobile.twitter.com and mobile.x.com redirect to x.com.
    origins: ['https://x.com'],
    matches: ['https://x.com/*'],
    itemSelector: 'article',

    scan(page: Page, url: URL): Found[] {
        const out: Found[] = [];
        for (const article of page.querySelectorAll('article')) {
            const f = postOf(article, page, url);
            if (f) out.push(f);
        }
        const p = profileItem(page, url);
        if (p) out.push(p);
        return out;
    },

    scanItem(el: PageElement, url: URL, page: Page): Found | null {
        return el.matches('article') ? postOf(el, page, url) : null;
    },

    scanPage(page: Page, url: URL): Found[] {
        const p = profileItem(page, url);
        return p ? [p] : [];
    },
};
