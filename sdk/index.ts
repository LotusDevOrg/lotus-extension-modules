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
// (posts, profiles, later listings and sellers), the link of each, and where
// a small button may go. It points at elements of the page and says nothing
// else: the extension reads the address of the link, turns it into what the
// vote is on, and writes every word the user sees. The button, the score, the
// vote flow, the checks and the wallet belong to the extension and are the
// same for every site. A module never signs, never fetches, never reads
// storage or cookies, never changes the page, and reads only the part of the
// page it needs.

/**
 * The version of this interface. A module states the one it is written for
 * (SiteModule.sdk); the extension builds modules of its own version only.
 *
 *   1  a module returned a target and a label.
 *   2  a module returns the item's link (and its author's), and sees the page
 *      through Page and PageElement.
 */
export const SDK_VERSION = 2;

/**
 * The RANK platforms a plain RANK vote can be written with, as the Lotus
 * node knows them (platform byte: twitter 1, nostr 2, telegram 3, poker 4,
 * localbusiness 5). A pull request of a module does not change this list: a
 * network that is not in it is a NewNetwork (below).
 */
export const RANK_PLATFORMS = ['twitter', 'nostr', 'telegram', 'poker', 'localbusiness'] as const;
export type RankPlatform = (typeof RANK_PLATFORMS)[number];

/**
 * A network that has no number yet: 'new:' and its id, in lower case letters,
 * digits and hyphens ('new:skylog'). Its module is written, tested and merged
 * like any other. Nobody can vote there, and the extension leaves the module
 * out, until the network has its definition and its number
 * (doc/SITE-MODULES.md, "A network that has no number yet").
 */
export type NewNetwork = `new:${string}`;

/**
 * An element of the page as a module sees it: it can be found, compared
 * (`===`, one object per element) and asked for its addresses and ids. It
 * has no text, no form value, no style, no event and nothing that changes
 * the page.
 */
export interface PageElement {
    querySelector(selector: string): PageElement | null;
    querySelectorAll(selector: string): readonly PageElement[];
    closest(selector: string): PageElement | null;
    matches(selector: string): boolean;
    contains(other: PageElement | null): boolean;
    /** Addresses, ids and structure only (doc/SITE-MODULES.md, "What a module can use"). */
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    readonly parentElement: PageElement | null;
    readonly nextElementSibling: PageElement | null;
    readonly previousElementSibling: PageElement | null;
}

/** The whole page, as a module sees it. */
export interface Page {
    querySelector(selector: string): PageElement | null;
    querySelectorAll(selector: string): readonly PageElement[];
}

/** An item of the page a vote can be on: elements, never words or ids. */
export interface Found {
    /** What the item is. The extension checks it against what the link says. */
    kind: 'post' | 'profile' | 'entity';
    /**
     * The item's own link: an <a href>, inside `container`. The extension
     * reads its address and works out the target of the vote from it: a link
     * that is not one of the site's items gives no button. For an entity, the
     * page's own link to it (on Wikipedia, its Wikidata link).
     */
    link: PageElement;
    /**
     * The link of the item's author, inside the same `container`, when the
     * item shows one. On some sites the item's link names an author the site
     * does not check (x.com/<anyone>/status/<number>): the extension takes the
     * author as read from the page only when both links name the same one, and
     * shows no button when they name two, or when this one is not a profile's.
     * On a network without a number no rule says yet which address is a
     * profile: the checks see a link that is like the item's own, and a
     * reviewer looks at the others. Whether it is the author of this item is
     * for the module to get right: a link in the text names somebody else.
     */
    authorLink?: PageElement;
    /**
     * Only for a site whose links name a channel by a name that can change
     * hands, and give its number elsewhere in the page: the element whose
     * attribute holds that number (Telegram: the message itself, while it
     * has its `data-view`). It may be outside `container`. The module only
     * points at it: which attribute is read, and how, is in the definition of
     * the network, and the extension checks that it is of the item of `link`.
     */
    idElement?: PageElement;
    /** The element the button goes in or after (see `place`), inside `container`. */
    anchor: PageElement;
    /** 'append': last child of anchor; 'after': next sibling of anchor (then `anchor` is not `container` itself); 'prepend': first child. */
    place: 'append' | 'after' | 'prepend';
    /** The element that holds the whole item (a post): its links and its button are inside. */
    container: PageElement;
}

export interface SiteModule {
    /** The SDK_VERSION the module is written for. */
    sdk: typeof SDK_VERSION;
    /** Stable id: settings key, message field. */
    id: string;
    /** Shown in the settings ("X (Twitter)"). */
    label: string;
    /** RANK platform the votes are written with (RANK_PLATFORMS), 'entity', or 'new:<id>' for a network without a number. */
    platform: RankPlatform | 'entity' | NewNetwork;
    /** Origins the content script runs on (checked by the background on every message). */
    origins: readonly string[];
    /** Manifest match patterns (host permissions and content_scripts.matches). */
    matches: readonly string[];
    /** Find the items of the page. `url` is the page's address. */
    scan(page: Page, url: URL): Found[];
    /** Selector of the elements that are items (posts): the content runtime looks only at those a mutation added. */
    itemSelector?: string;
    /**
     * Incremental scanning (optional, with `itemSelector`): the item one
     * element is (an element matching itemSelector), or null; and the
     * page-level items (a profile header), looked for when the address
     * changes or the page grows. Without them the runtime calls `scan` on
     * the whole page, throttled. The `container` of what scanItem finds is
     * that element, or inside it.
     */
    scanItem?(el: PageElement, url: URL, page: Page): Found | null;
    scanPage?(page: Page, url: URL): Found[];
}

export { jsonAttribute } from './attributes';
