// SPDX-License-Identifier: MIT
// What a module may give as its `platform`: a network that has a number, or
// 'new:<id>' for one that has none yet. The lint (scripts/shapes.mjs) and the
// checks (harness/check.ts) use this file.
//
// The maintainers give the numbers. One who adds a network here adds it to
// RANK_PLATFORMS (sdk/index.ts) in the same change.

/** The networks a plain vote can be written for: RANK_PLATFORMS of the SDK, in the same order. */
export const NUMBERED = ['twitter', 'nostr', 'telegram', 'poker', 'localbusiness'];

/** STOPGAP, like harness/resolve.ts: the sites of the networks whose links the checks of this repository can read, by the hosts a link of the network names. */
export const SITES = {
    twitter: ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    telegram: ['t.me'],
};

/** Those networks: the ones harness/resolve.ts can read. */
export const READABLE = Object.keys(SITES);

/** Networks whose number is reserved: votes start once a released node shows them. Until then a module is written like for any new network. */
const RESERVED = ['facebook', 'youtube'];

/** In use, and not a site. */
const HELD = ['lotus'];

/** Other names of the networks above. */
const ALSO = { x: 'twitter', 'x-com': 'twitter', 't-me': 'telegram', 'youtu-be': 'youtube', fb: 'facebook' };

const NEW = 'new:';
/** The form of an id, with two characters at least. */
const ID = /^(?=.{2,32}$)[a-z0-9]+(-[a-z0-9]+)*$/;

const SAME = { 0: 'o', 1: 'l', 2: 'z', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', i: 'l' };
/** The id with what reads the same written the same: telegrarn and te1egram are telegram. */
const seen = (id) => id.replace(/-/g, '').replace(/[0-9i]/g, (c) => SAME[c] ?? c).replace(/rn/g, 'm').replace(/vv/g, 'w');

/** One letter more, less, changed, or two that changed places. */
function oneApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const rest = (x, y) => a.slice(i + x) === b.slice(i + y);
    return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}

/** The network an id is, or can be taken for, or null. Short names are also plain words (poker): only the longer ones are looked for inside an id or one letter away. */
function takenFor(id) {
    if (Object.hasOwn(ALSO, id)) return ALSO[id];
    for (const known of [...NUMBERED, 'entity', ...RESERVED, ...HELD]) {
        const name = seen(known);
        if (seen(id) === name) return known;
        if (name.length >= 6 && (oneApart(seen(id), name) || id.split('-').some((part) => seen(part) === name))) return known;
    }
    return null;
}

/** Is this the id of a network that is in use, or whose number is reserved? */
export function networkNamed(id) {
    return [...NUMBERED, ...RESERVED, ...HELD, 'entity'].includes(id);
}

/** Is it the platform of a network that has no number yet? */
export function isNewNetwork(platform) {
    return typeof platform === 'string' && platform.startsWith(NEW);
}

/** What to say of a network that has no number yet: "<id>: …", or null for any other platform. */
export function newNetworkNotice(platform) {
    if (!isNewNetwork(platform)) return null;
    const id = platform.slice(NEW.length);
    return RESERVED.includes(id) ? `${id}: a number is reserved for it; votes start once a released node shows them` : `${id}: no network number yet`;
}

/** What is wrong with a module's platform, and what to write, or null. */
export function platformProblem(platform) {
    if (typeof platform !== 'string') return `platform: one of '${READABLE.join("', '")}', 'entity', or 'new:<id>' for a network that has no number yet`;
    if (platform === 'entity' || READABLE.includes(platform)) return null;
    if (NUMBERED.includes(platform)) return `platform "${platform}": this repository cannot read the links of this network yet, so a module for it cannot be tested here. Say in an issue that you want to write it (CONTRIBUTING.md).`;
    const id = isNewNetwork(platform) ? platform.slice(NEW.length) : platform;
    const taken = takenFor(id);
    const has = taken === 'entity' || NUMBERED.includes(taken);
    const right = taken && (RESERVED.includes(taken) ? `${NEW}${taken}` : taken);
    if (taken && (id === taken || Object.hasOwn(ALSO, id))) {
        if (platform === right) return null;
        if (HELD.includes(taken)) return `platform "${platform}": ${taken} is in use already, and is not a site a module can be written for. If you mean another network, choose another id, or say so in your issue.`;
        return `platform "${platform}": this is ${taken}, ${has ? 'which has a number already' : 'whose number is reserved'}: write platform: '${right}'.`;
    }
    if (!ID.test(id)) return `platform "${platform}": after 'new:' comes the id of the network: a-z, 0-9 and single hyphens between them, 2 to 32 characters, like 'new:skylog'.`;
    if (taken) return `platform "${platform}": this id can be taken for ${taken}. ${HELD.includes(taken) ? 'If' : `If it is ${taken}, write platform: '${right}'; if`} it is another network, choose an id that cannot be mistaken, or say so in your issue.`;
    if (!isNewNetwork(platform)) return `platform "${platform}": this network has no number yet. Write platform: 'new:${id}' in the module, without 'as', and leave RANK_PLATFORMS (sdk/index.ts) as it is. (doc/MIGRATE-1-TO-2.md)`;
    return null;
}
