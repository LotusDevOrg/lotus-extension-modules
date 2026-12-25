// SPDX-License-Identifier: MIT
// The bytes of a RANK vote: the output script a vote writes on the chain
// (the public RANK format, "Format A"). Shown in the panel, never sent.
//
//   OP_RETURN <"RANK"> OP_1 (for) | OP_0 (against) <number of the network> <profile> [<post: 8 bytes, big-endian>]
//
// X handles are padded on the left with zero bytes to 16 bytes. The profile
// of an entity is its id: SHA-256 of "lotus-entity-v1", a zero byte and the
// key, the first 16 bytes in base32.
// STOPGAP for networks other than entities: see networks.ts.
import type { Found } from './runtime/modules/types';
import { ENTITY_NUMBER, networkOf } from './networks';

export type Direction = 'for' | 'against';

/** One piece of the script, for the panel. */
export interface Part {
    hex: string;
    what: string;
}

export interface VoteScript {
    hex: string;
    parts: Part[];
    /** The profile as a node reports it (for an entity, its id). */
    profile: string;
}

const MAX_PROFILE_BYTES = 64;
const X_PROFILE_BYTES = 16;

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const push = (b: Uint8Array): string => b.length.toString(16).padStart(2, '0') + toHex(b); // (never over 75 bytes here)

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** The id of an entity key ("wd:Q243"). */
export async function entityId(key: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lotus-entity-v1\0${key}`)));
    let bits = '';
    for (const b of digest.subarray(0, 16)) bits += b.toString(2).padStart(8, '0');
    let out = '';
    for (let i = 0; i < bits.length; i += 5) out += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
    return out;
}

/** The script of a vote on `target`. Throws, with the reason, when none can be written. */
export async function voteScript(target: Found['target'], direction: Direction): Promise<VoteScript> {
    const entity = target.platform === 'entity';
    const number = entity ? ENTITY_NUMBER : networkOf(target.platform)?.number;
    if (number === undefined) throw new Error(`"${target.platform}" has no number yet, and a vote needs one: ask for it in an issue. Until then this is normal, and no mistake of your module.`);
    const profile = target.platform === 'entity' ? await entityId(target.key) : target.profile;
    let bytes: Uint8Array = new TextEncoder().encode(profile);
    if (!bytes.length) throw new Error('No profile id.');
    if (bytes.length > MAX_PROFILE_BYTES) throw new Error(`The profile id is ${bytes.length} bytes long; a vote carries at most ${MAX_PROFILE_BYTES}.`);
    if (target.platform === 'twitter' && bytes.length < X_PROFILE_BYTES) {
        const padded = new Uint8Array(X_PROFILE_BYTES);
        padded.set(bytes, X_PROFILE_BYTES - bytes.length);
        bytes = padded;
    }
    const parts: Part[] = [
        { hex: '6a', what: 'OP_RETURN' },
        { hex: '0452414e4b', what: '"RANK"' },
        direction === 'for' ? { hex: '51', what: 'OP_1: for' } : { hex: '00', what: 'OP_0: against' },
        { hex: push(new Uint8Array([number])), what: `network ${number} (${target.platform})` },
        { hex: push(bytes), what: entity ? `entity id ${profile}` : `profile ${profile}` },
    ];
    const post = target.platform === 'entity' ? undefined : target.post;
    if (post !== undefined) {
        if (!/^[0-9]{1,20}$/.test(post) || BigInt(post) >= 1n << 64n) throw new Error(`Post "${post}" is not a number of at most 8 bytes.`);
        parts.push({ hex: `08${BigInt(post).toString(16).padStart(16, '0')}`, what: `post ${BigInt(post)}` });
    }
    return { hex: parts.map((p) => p.hex).join(''), parts, profile };
}
