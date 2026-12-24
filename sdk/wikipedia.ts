// SPDX-License-Identifier: MIT
// The entity key of a Wikipedia article, from the page's own Wikidata link.
//
// A stable copy of the Lotus extension's own function (the extension builds
// the modules against its own, and its tests check that both give the same
// key). No network call, no page text: only the href of one of the links
// below, and never a link inside the article's text (editors can write an
// element with these ids or classes there, and would choose what is voted on).

/** What keyFromWikipedia reads a page through (a Document). */
export interface QuerySelectable {
    querySelector(selector: string): { getAttribute(name: string): string | null } | null;
}

/**
 * The selectors keyFromWikipedia reads, in order. Each must match an <a>
 * whose href is a Wikidata item address:
 *   1. `#t-wikibase a[href]`   the "Wikidata item" entry of the page tools;
 *   2. `a.wbc-editpage[href]`  the "Edit links" link of the language list,
 *      also present on pages whose tools menu is collapsed.
 */
export const WIKIPEDIA_LINK_SELECTORS: readonly string[] = Object.freeze(['#t-wikibase a[href]', 'a.wbc-editpage[href]']);

/** The article's text and what editors can write into it (MediaWiki). */
const CONTENT_SELECTOR = '#mw-content-text, .mw-parser-output, #bodyContent';

const QID_RE = /^Q[1-9][0-9]{0,18}$/;
const WIKIDATA_HOSTS = ['www.wikidata.org', 'wikidata.org', 'm.wikidata.org'];
const ITEM_PATH_RE = /^\/(?:wiki\/(?:Special:EntityPage\/|Special:EntityData\/)?|entity\/)(Q[0-9]+)(?:\.[a-z]+)?$/;

/** QID of a Wikidata item link (absolute or protocol-relative), or null. */
function qidFromHref(href: unknown): string | null {
    if (typeof href !== 'string') return null;
    let u: URL;
    try {
        u = new URL(href.startsWith('//') ? 'https:' + href : href);
    } catch {
        return null;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!WIKIDATA_HOSTS.includes(u.hostname)) return null;
    const m = ITEM_PATH_RE.exec(u.pathname);
    return m && QID_RE.test(m[1]) ? m[1] : null;
}

interface LinkLike {
    getAttribute?(name: string): string | null;
    closest?(selector: string): unknown;
    href?: unknown;
}

/** `wd:` key of a Wikipedia article from the page's own Wikidata link, or null. */
export function keyFromWikipedia(doc: QuerySelectable | null | undefined): string | null {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    const d = doc as QuerySelectable & { querySelectorAll?(selector: string): ArrayLike<LinkLike> };
    for (const sel of WIKIPEDIA_LINK_SELECTORS) {
        const all: Array<LinkLike | null> = typeof d.querySelectorAll === 'function' ? Array.from(d.querySelectorAll(sel)) : [d.querySelector(sel) as LinkLike | null];
        const a = all.find((x) => x && !(typeof x.closest === 'function' && x.closest(CONTENT_SELECTOR)));
        if (!a) continue;
        const href = typeof a.getAttribute === 'function' ? a.getAttribute('href') : a.href;
        const q = qidFromHref(href);
        if (q) return 'wd:' + q;
    }
    return null;
}
