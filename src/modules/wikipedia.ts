// SPDX-License-Identifier: MIT
// Wikipedia articles: the entity of the article, from the page's own
// Wikidata link (keyFromWikipedia: "Wikidata item" of the page tools, or
// "Edit links"); no page text, no network call. An article without the
// link shows nothing. One button, next to the article's title.
import { keyFromWikipedia, type Found, type SiteModule } from 'lotus-site-sdk';

export const wikipedia: SiteModule = {
    id: 'wikipedia',
    label: 'Wikipedia (articles)',
    platform: 'entity',
    origins: [],
    matches: ['https://*.wikipedia.org/wiki/*'],

    scan(root: ParentNode, url: URL): Found[] {
        if (!/^[a-z0-9-]+(\.m)?\.wikipedia\.org$/.test(url.hostname) || !url.pathname.startsWith('/wiki/')) return [];
        const doc = (root as Node).ownerDocument || (root as Document);
        if (!doc || typeof (doc as Document).querySelector !== 'function') return [];
        const key = keyFromWikipedia(doc as Document);
        if (!key) return [];
        const heading = (doc as Document).querySelector('#firstHeading, h1');
        if (!heading) return [];
        return [{ kind: 'entity', target: { platform: 'entity', key }, anchor: heading, place: 'append', container: heading, label: key }];
    },
};

/** Any https Wikipedia site: the origin check is by host pattern. */
export function isWikipediaOrigin(origin: string): boolean {
    return /^https:\/\/[a-z0-9-]+(\.m)?\.wikipedia\.org$/.test(origin);
}
