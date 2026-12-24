// SPDX-License-Identifier: MIT
// What the developer extension knows of each network: its number in a vote,
// what an id looks like, and the public address of an item. A module can be
// tried for a network that is not in this list: its buttons show, and the
// panel says that no vote can be written for it yet.
//
// TEMPORARY: today the module itself says what a vote is on (Found.target).
// Once the extension reads that from the item's own link (docs/first-module.md,
// "the interface will change once"), this table, linkFromIds (item.ts) and
// the plain vote of script.ts go away.

export interface Network {
    /** The byte a vote carries (Format A, third push). */
    number: number;
    label: string;
    /** The ids votes on this network use. */
    profile: RegExp;
    profileIs: string;
    /** The address of an item, when the ids alone give it. */
    link?: (profile: string, post?: string) => string;
}

export const NETWORKS: Readonly<Record<string, Network>> = {
    twitter: {
        number: 1,
        label: 'X (Twitter)',
        profile: /^[a-z0-9_]{1,15}$/,
        profileIs: 'the handle in lower case, without "@", at most 15 characters',
        link: (p, post) => `https://x.com/${p}${post ? `/status/${post}` : ''}`,
    },
    nostr: { number: 2, label: 'Nostr', profile: /^npub1[02-9ac-hj-np-z]{58}$/, profileIs: 'the npub1… key, in lower case' },
    telegram: {
        number: 3,
        label: 'Telegram',
        profile: /^(-100[1-9][0-9]{9}|[1-9][0-9]{0,15})$/,
        profileIs: 'the numeric chat id ("-100" and the 10 digits of the channel), never the @name: a name can change hands',
        // A message by its numeric chat id: Telegram opens it for a member of the channel.
        link: (p, post) => (post && p.startsWith('-100') ? `https://t.me/c/${p.slice(4)}/${post}` : ''),
    },
    poker: { number: 4, label: 'Poker', profile: /^\S+$/, profileIs: 'the player id' },
    localbusiness: { number: 5, label: 'Local business', profile: /^\S+$/, profileIs: 'the establishment id' },
};

/** Entities ("Rank Everything"): the number of the platform `entity`. */
export const ENTITY_NUMBER = 6;

export function networkOf(platform: string): Network | undefined {
    return Object.hasOwn(NETWORKS, platform) ? NETWORKS[platform] : undefined;
}
