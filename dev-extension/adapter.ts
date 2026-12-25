// SPDX-License-Identifier: MIT
// From a module to the button files. A module points at elements
// (sdk/index.ts); the buttons need what a vote is on. In between, as in the
// extension: the module sees the page through harness/page-view.ts, and the
// address of the link it points at is read by harness/resolve.ts.
//
// A network that has no number yet ('new:<id>') still gets its buttons, so
// that a new module can be seen on its site: such an item is `open`. Its link
// takes the place of the target, it has no score, and no vote can be written.
import type { Found as Pointed, NewNetwork, RankPlatform, SiteModule } from 'lotus-site-sdk';
import { itemsOf, type Item } from '../harness/check';
import { pageOf, viewOf } from '../harness/page-view';
import type { Found, SiteModule as Buttons } from './runtime/modules/types';

export interface Shown extends Found {
    /** The address of the item's own link. */
    link: string;
    /** Only when the link claims its author (harness/check.ts, Item.author). */
    author?: Item['author'];
    /** No number for this network yet: `target` holds the link, not an id. */
    open: boolean;
}

/** The module as the button files take it. */
export interface ButtonModule extends Buttons {
    scan(root: ParentNode, url: URL): Shown[];
    scanItem?(el: Element, url: URL): Shown | null;
    scanPage?(doc: Document, url: URL): Shown[];
}

/** One item as the buttons take it. */
function shownOf(mod: SiteModule, { kind, target: of, anchor, place, container, link, author }: Item): Shown {
    const from = { kind: kind === 'message' ? 'post' as const : kind, anchor, place, container, link, ...(author ? { author } : {}) };
    if (!of) return { ...from, target: { platform: mod.platform as NewNetwork, profile: link }, label: link, open: true };
    const { platform, profile, post } = of;
    const target = platform === 'entity' ? { platform: 'entity' as const, key: profile } : { platform: platform as RankPlatform, profile, ...(post ? { post } : {}) };
    return { ...from, target, label: post ? `${profile} · post ${post}` : profile, open: false };
}

/** `problem` is told of a scan that fails or breaks a rule; nothing is thrown. */
export function buttonModule(mod: SiteModule, doc: Document, problem: (text: string, e?: unknown) => void): ButtonModule {
    const read = (what: string, url: URL, scan: (url: URL) => Pointed[], asked?: Element): Shown[] => {
        try {
            const found = scan(new URL(url));
            const { items, problems } = itemsOf(mod, found, doc, url, asked && new Map(found.map((f) => [f, asked])));
            // (an item that is none has no name but its place in the list: said once, whatever the place)
            for (const p of problems) problem(p.replace(/^item \d+: /, ''));
            return items.map((item) => shownOf(mod, item));
        } catch (e) {
            problem(`${what} failed: ${e instanceof Error ? e.message : String(e)}`, e);
            return [];
        }
    };
    const page = pageOf(doc);
    return {
        id: mod.id,
        label: mod.label,
        platform: mod.platform,
        ...(mod.itemSelector ? { itemSelector: mod.itemSelector } : {}),
        scan: (_root, url) => read('scan', url, (u) => mod.scan(page, u)),
        ...(mod.scanItem ? { scanItem: (el: Element, url: URL) => read('scanItem', url, (u) => [mod.scanItem!(viewOf(el), u, page)].filter((f) => f !== null), el)[0] ?? null } : {}),
        ...(mod.scanPage ? { scanPage: (_doc: Document, url: URL) => read('scanPage', url, (u) => mod.scanPage!(page, u)) } : {}),
    };
}
