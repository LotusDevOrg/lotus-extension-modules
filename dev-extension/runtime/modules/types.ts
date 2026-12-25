// SPDX-License-Identifier: MIT
// In place of the extension's own modules/types.ts, which is not in this
// repository: an item as the button files take it, with what the vote is on
// and with real elements of the page. A module gives neither
// (sdk/index.ts): ../../adapter.ts makes these from what it points at.
import type { NewNetwork, RankPlatform } from 'lotus-site-sdk';

export interface RankTargetRef {
    /** 'new:<id>' has no number: `profile` is then the item's link. */
    platform: RankPlatform | NewNetwork;
    profile: string;
    post?: string;
}

export interface EntityTargetRef {
    platform: 'entity';
    key: string;
}

export interface Found {
    kind: 'post' | 'profile' | 'entity';
    target: RankTargetRef | EntityTargetRef;
    entity?: EntityTargetRef;
    anchor: Element;
    place: 'append' | 'after' | 'prepend';
    container: Element;
    label: string;
}

export interface SiteModule {
    id: string;
    label: string;
    platform: RankPlatform | 'entity' | NewNetwork;
    scan(root: ParentNode, url: URL): Found[];
    itemSelector?: string;
    scanItem?(el: Element, url: URL): Found | null;
    scanPage?(doc: Document, url: URL): Found[];
    /** Page-level elements to watch: no module of this repository has any. */
    pageWatch?: string;
}
