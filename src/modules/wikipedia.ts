// SPDX-License-Identifier: MIT
// Wikipedia articles: the entity of the article, by the page's own Wikidata
// link ("Wikidata item" of the page tools, or "Edit links"); no page text, no
// network call. An article without the link shows nothing. One button, next
// to the article's title.
import { SDK_VERSION, type Found, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';

/** The page's own links to its Wikidata item: the page tools, then the language list (a page whose tools menu is collapsed). */
const ITEM_LINKS = ['#t-wikibase a[href]', 'a.wbc-editpage[href]'] as const;

/** The article and what editors can write into it: they would choose what is voted on with a link of their own there. */
const CONTENT = '#mw-content-text, .mw-parser-output, #bodyContent';

const ITEM_RE = /^(?:https:)?\/\/(?:www\.|m\.)?wikidata\.org\/(?:wiki\/(?:Special:EntityPage\/)?|entity\/)Q[1-9][0-9]*(?:[?#]|$)/;

function itemLink(page: Page): PageElement | null {
    for (const sel of ITEM_LINKS) {
        const own = page.querySelectorAll(sel).find((a) => !a.closest(CONTENT));
        if (own && ITEM_RE.test(own.getAttribute('href') ?? '')) return own;
    }
    return null;
}

export const wikipedia: SiteModule = {
    sdk: SDK_VERSION,
    id: 'wikipedia',
    label: 'Wikipedia (articles)',
    platform: 'entity',
    origins: [],
    matches: ['https://*.wikipedia.org/wiki/*'],

    scan(page: Page, url: URL): Found[] {
        if (!/^[a-z0-9-]+(\.m)?\.wikipedia\.org$/.test(url.hostname) || !url.pathname.startsWith('/wiki/')) return [];
        const link = itemLink(page);
        const heading = page.querySelector('#firstHeading, h1');
        // The item is the whole page: its title and its Wikidata link are far apart.
        const container = heading?.closest('body');
        if (!link || !heading || !container) return [];
        return [{ kind: 'entity', link, anchor: heading, place: 'append', container }];
    },
};

/** Any https Wikipedia site: the origin check is by host pattern. */
export function isWikipediaOrigin(origin: string): boolean {
    return /^https:\/\/[a-z0-9-]+(\.m)?\.wikipedia\.org$/.test(origin);
}
