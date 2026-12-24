// SPDX-License-Identifier: MIT
// The site-module SDK: what a module returns, and the few facts of Lotus a
// module may use. Modules import it as 'lotus-site-sdk'.
//
// Stable: the Lotus extension builds the modules of this repository against
// its own definitions of these types and values, and its tests check that
// they are the same as the ones here. A change here is a change of the
// extension's interface: open an issue first (CONTRIBUTING.md).
//
// A module knows ONE site: how to find the things a RANK vote can be on
// (posts, profiles, later listings and sellers), the stable id of each, and
// where a small button may go. Everything else (the button, the score, the
// vote flow, the checks, the wallet) belongs to the extension and is the
// same for every site. A module never signs, never fetches, never reads
// storage or cookies, never changes the page, and reads only the part of
// the page it needs.

/**
 * The RANK platforms a plain RANK vote can be written with, as the Lotus
 * node knows them (platform byte: twitter 1, nostr 2, telegram 3, poker 4,
 * localbusiness 5). A site needs one of these, or `'entity'` (below). A new
 * platform needs a new platform byte in the node first.
 */
export const RANK_PLATFORMS = ['twitter', 'nostr', 'telegram', 'poker', 'localbusiness'] as const;
export type RankPlatform = (typeof RANK_PLATFORMS)[number];

/**
 * What a vote is on. Two shapes:
 *   - a social item: {platform, profile, post?} (RANK platform, profile,
 *     numeric post id of at most 8 bytes);
 *   - an entity ("Rank Everything"): {platform: 'entity', key}, the key
 *     computed from the page ADDRESS or the page's own links, never from
 *     its text: 'dns:<host>', 'wd:Q…' (keyFromWikipedia(document), from the
 *     page's own Wikidata link); GTIN / ISBN keys later.
 */
export interface EntityTargetRef {
    platform: 'entity';
    key: string;
}

export interface RankTargetRef {
    platform: RankPlatform;
    profile: string;
    post?: string;
}

export interface Found {
    kind: 'post' | 'profile' | 'entity';
    target: RankTargetRef | EntityTargetRef;
    /** The entity this item is about, when the module knows it: voted on instead of, or beside, the social target. */
    entity?: EntityTargetRef;
    /** The element the button goes in or after (see `place`). */
    anchor: Element;
    /** 'append': last child of anchor; 'after': next sibling of anchor; 'prepend': first child. */
    place: 'append' | 'after' | 'prepend';
    /** The element that holds the whole item (a post), used to avoid adding twice. */
    container: Element;
    /** Label shown in the confirmation ("@handle's post"). */
    label: string;
}

export interface SiteModule {
    /** Stable id: settings key, message field. */
    id: string;
    /** Shown in the settings ("X (Twitter)"). */
    label: string;
    /** RANK platform the votes are written with (RANK_PLATFORMS), or 'entity'. */
    platform: RankPlatform | 'entity';
    /** Origins the content script runs on (checked by the background on every message). */
    origins: string[];
    /** Manifest match patterns (host permissions and content_scripts.matches). */
    matches: string[];
    /** Find the vote targets in a part of the page. `url` is the page's address. */
    scan(root: ParentNode, url: URL): Found[];
    /** Selector of the elements that are items (posts): the content runtime looks only at those a mutation added. */
    itemSelector?: string;
    /**
     * Incremental scanning (optional, with `itemSelector`): the item one
     * element is (an element matching itemSelector), or null; and the
     * page-level items (a profile header), looked for when the address
     * changes or the page grows. Without them the runtime calls `scan` on
     * the whole page, throttled.
     */
    scanItem?(el: Element, url: URL): Found | null;
    scanPage?(doc: Document, url: URL): Found[];
}

export { keyFromWikipedia, WIKIPEDIA_LINK_SELECTORS, type QuerySelectable } from './wikipedia';
