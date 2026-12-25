// SPDX-License-Identifier: MIT
// STOPGAP: it stands in for entityKey of the extension's own resolver (with
// entityId and entityTarget: the same names, arguments and results). Do not add
// to it and do not copy it.
//
// Votes on a website (dns:example.com) or on what a Wikidata item is about
// (wd:Q243). These are not definitions of a network: an app offers "vote on
// this website" as a choice of its own, and a post's link never becomes one.
import { readAddress } from './resolve';

export interface EntityTarget {
    network: 'entity';
    kind: 'entity';
    platform: { name: 'entity'; byte: 6 };
    /** entityId(key): what the vote holds on the chain. */
    profile: string;
    key: string;
    claimed: readonly [];
}

const WIKIDATA = ['www.wikidata.org', 'm.wikidata.org', 'wikidata.org'];
const ITEM = /^(?:wiki\/(?:Special:EntityPage\/)?|entity\/)(Q[1-9][0-9]{0,18})$/;

/** The key an https address stands for: the Wikidata item it is the page of, else the website. */
export function entityKey(address: string): { key: string; scheme: 'wd' | 'dns' } | null {
    const at = readAddress(address);
    if (!at) return null;
    const item = WIKIDATA.includes(at.host) ? ITEM.exec(at.path.join('/')) : null;
    if (item) return { key: `wd:${item[1]}`, scheme: 'wd' };
    // No IP address (a last label with a digit first is one), no name longer than DNS has.
    const labels = at.host.split('.');
    if (/^[0-9]/.test(labels[labels.length - 1]) || at.host.length > 253 || labels.some((l) => l.length > 63)) return null;
    const host = labels[0] === 'www' && labels.length > 2 ? labels.slice(1).join('.') : at.host;
    return { key: `dns:${host}`, scheme: 'dns' };
}

/** The 26 characters a key is written as on the chain. */
export function entityId(key: string): string {
    const bytes = sha256(new TextEncoder().encode(`lotus-entity-v1\0${key}`)).slice(0, 16);
    let bits = '';
    for (const b of bytes) bits += b.toString(2).padStart(8, '0');
    return bits.match(/.{1,5}/g)!.map((five) => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(five.padEnd(5, '0'), 2)]).join('');
}

export function entityTarget(key: string): EntityTarget {
    return { network: 'entity', kind: 'entity', platform: { name: 'entity', byte: 6 }, profile: entityId(key), key, claimed: [] };
}

/** The first 32 bits of the fraction of a root of the first primes (FIPS 180-4), without rounding. */
function constants(count: number, root: 2n | 3n): number[] {
    const out: number[] = [];
    for (let n = 2; out.length < count; n++) {
        let prime = true;
        for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
        if (!prime) continue;
        const of = BigInt(n) << (32n * root);
        let low = 0n;
        let high = 1n << 40n;
        while (high - low > 1n) {
            const mid = (low + high) >> 1n;
            if (mid ** root <= of) low = mid;
            else high = mid;
        }
        out.push(Number(low & 0xffffffffn));
    }
    return out;
}

/** SHA-256 (the browser's own is asynchronous). */
function sha256(message: Uint8Array): Uint8Array {
    const k = constants(64, 3n);
    const h = constants(8, 2n);
    const padded = new Uint8Array(((message.length + 72) >> 6) << 6);
    padded.set(message);
    padded[message.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 4, message.length * 8);
    const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));
    for (let at = 0; at < padded.length; at += 64) {
        const w: number[] = [];
        for (let i = 0; i < 64; i++) {
            if (i < 16) w.push(view.getUint32(at + 4 * i));
            else {
                const a = turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ (w[i - 15] >>> 3);
                const b = turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                w.push((w[i - 16] + a + w[i - 7] + b) | 0);
            }
        }
        const s = [...h];
        for (let i = 0; i < 64; i++) {
            const e = s[4];
            const one = (s[7] + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & s[5]) ^ (~e & s[6])) + k[i] + w[i]) | 0;
            const a = s[0];
            const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & s[1]) ^ (a & s[2]) ^ (s[1] & s[2]))) | 0;
            s.pop();
            s.unshift((one + two) | 0);
            s[4] = (s[4] + one) | 0;
        }
        for (let i = 0; i < 8; i++) h[i] = (h[i] + s[i]) | 0;
    }
    const out = new DataView(new ArrayBuffer(32));
    h.forEach((x, i) => out.setUint32(4 * i, x));
    return new Uint8Array(out.buffer);
}
