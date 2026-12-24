// SPDX-License-Identifier: MIT
// The rules every site module and everything it finds must follow, as
// plain checks: the tests (test/contract.test.ts) and the playground
// (playground/) use the same ones. Each check returns a list of problems,
// empty when all is well.
import { RANK_PLATFORMS, type Found, type SiteModule } from 'lotus-site-sdk';
import { ID_RE, ORIGIN_RE, hasUnseen, matchProblem, noNumber } from './patterns.mjs';

/** The key the extension gives an item: "<platform>/<profile>[/<post>]" or "entity/<key>". */
export function keyOf(f: Pick<Found, 'target'>): string {
    const t = f.target;
    if (t.platform === 'entity') return `entity/${t.key}`;
    return `${t.platform}/${t.profile}${t.post ? '/' + t.post : ''}`;
}

const POST_RE = /^[0-9]{1,20}$/;
const MAX_POST = 2n ** 64n - 1n;
const MAX_LABEL = 200;
// A RANK profile is written as UTF-8 in the vote; the extension refuses a longer one.
const MAX_PROFILE_BYTES = 64;

function hostOfMatch(m: string): string | null {
    const r = /^https:\/\/([^/]+)\//.exec(m);
    return r ? r[1] : null;
}

/** Does a match pattern's host cover this origin's host? */
function matchCovers(match: string, origin: string): boolean {
    const host = hostOfMatch(match);
    const o = /^https:\/\/([^/]+)$/.exec(origin);
    if (!host || !o) return false;
    if (host.startsWith('*.')) return o[1] === host.slice(2) || o[1].endsWith(host.slice(1));
    return o[1] === host;
}

/**
 * A network without a number is no mistake of the module: this says so, and
 * null for a network that has one. The refusal is in the maintainers' release
 * step (scripts/networks.mjs), before the module goes into the extension.
 */
export function networkNotice(m: Pick<SiteModule, 'platform'>): string | null {
    return m.platform === 'entity' || (RANK_PLATFORMS as readonly string[]).includes(m.platform) ? null : noNumber(m.platform);
}

/** Problems of a module's description (id, platform, origins, match patterns, optional methods). */
export function checkModule(m: SiteModule): string[] {
    const out: string[] = [];
    if (!ID_RE.test(m.id)) out.push(`id "${m.id}": lower case letters, digits and "-", 2 to 32 characters`);
    if (typeof m.label !== 'string' || !m.label.trim()) out.push('label: empty');
    else if (hasUnseen(m.label)) out.push('label: it holds a control character, or one that is not seen');
    if (typeof m.platform !== 'string' || !ID_RE.test(m.platform)) out.push(`platform "${String(m.platform)}": the name of a network, like an id`);
    if (!Array.isArray(m.matches) || m.matches.length === 0) out.push('matches: at least one match pattern');
    for (const p of m.matches || []) {
        const bad = matchProblem(p);
        if (bad) out.push(bad);
    }
    if (new Set(m.matches).size !== (m.matches || []).length) out.push('matches: duplicates');
    for (const o of m.origins || []) {
        if (!ORIGIN_RE.test(o)) out.push(`origin "${o}": https://<host>, no path, no "*"`);
        else if (!m.matches.some((p) => matchCovers(p, o))) out.push(`origin "${o}": not covered by any match pattern`);
    }
    if (new Set(m.origins).size !== (m.origins || []).length) out.push('origins: duplicates');
    if (typeof m.scan !== 'function') out.push('scan: missing');
    if (m.scanItem && !m.itemSelector) out.push('scanItem without itemSelector');
    if (m.itemSelector && !m.scanItem) out.push('itemSelector without scanItem');
    if (m.scanPage && !m.scanItem) out.push('scanPage without scanItem (the runtime calls scanPage only for incremental modules)');
    return out;
}

function utf8Length(s: string): number {
    return new TextEncoder().encode(s).length;
}

/** Problems of one item a module found in `doc`. */
export function checkFound(m: SiteModule, f: Found, doc: Document): string[] {
    const out: string[] = [];
    const where = `${f.kind} ${f.target ? keyOf(f) : '(no target)'}`;
    if (!['post', 'profile', 'entity'].includes(f.kind)) out.push(`${where}: kind "${f.kind}"`);
    const t = f.target as unknown as Record<string, unknown> | undefined;
    if (!t || typeof t !== 'object') {
        out.push(`${where}: no target`);
        return out;
    }
    if (t.platform === 'entity') {
        if (typeof t.key !== 'string' || !/^[a-z]+:\S+$/.test(t.key)) out.push(`${where}: entity key "${String(t.key)}" is not "<scheme>:<value>"`);
        if (f.kind === 'post' || f.kind === 'profile') out.push(`${where}: an entity target is kind "entity"`);
        if (Object.keys(t).sort().join() !== 'key,platform') out.push(`${where}: an entity target holds platform and key only`);
    } else {
        if (t.platform !== m.platform) out.push(`${where}: platform "${String(t.platform)}", the module's is "${m.platform}"`);
        if (typeof t.profile !== 'string' || !t.profile) out.push(`${where}: no profile`);
        else if (utf8Length(t.profile) > MAX_PROFILE_BYTES) out.push(`${where}: profile longer than ${MAX_PROFILE_BYTES} bytes`);
        if (t.post !== undefined) {
            if (typeof t.post !== 'string' || !POST_RE.test(t.post) || BigInt(t.post) > MAX_POST) out.push(`${where}: post "${String(t.post)}" is not a number of at most 8 bytes`);
            if (f.kind !== 'post') out.push(`${where}: a target with a post is kind "post"`);
        } else if (f.kind === 'post') out.push(`${where}: kind "post" without a post id`);
        if (f.kind === 'entity') out.push(`${where}: kind "entity" needs an entity target`);
        const extra = Object.keys(t).filter((k) => !['platform', 'profile', 'post'].includes(k));
        if (extra.length) out.push(`${where}: target fields ${extra.join(', ')} (only platform, profile, post leave the page)`);
    }
    if (f.entity !== undefined && (f.entity.platform !== 'entity' || typeof f.entity.key !== 'string')) out.push(`${where}: entity is not {platform: 'entity', key}`);
    if (!['append', 'after', 'prepend'].includes(f.place)) out.push(`${where}: place "${f.place}"`);
    const isEl = (x: unknown): x is Element => !!x && typeof x === 'object' && (x as Node).nodeType === 1;
    if (!isEl(f.anchor)) out.push(`${where}: anchor is not an element`);
    if (!isEl(f.container)) out.push(`${where}: container is not an element`);
    if (isEl(f.anchor) && isEl(f.container)) {
        if (!doc.contains(f.anchor)) out.push(`${where}: anchor is not in the page`);
        if (!f.container.contains(f.anchor)) out.push(`${where}: anchor is not inside container`);
        if (f.place === 'after' && !f.anchor.parentElement) out.push(`${where}: place "after" needs an anchor with a parent`);
        const tag = f.anchor.tagName.toLowerCase();
        if (f.place !== 'after' && ['img', 'input', 'br', 'hr', 'svg', 'video', 'audio', 'iframe', 'textarea', 'select', 'a', 'button'].includes(tag)) {
            out.push(`${where}: a button cannot go inside <${tag}> (use place "after" or another anchor)`);
        }
    }
    if (typeof f.label !== 'string' || !f.label.trim()) out.push(`${where}: empty label`);
    else if (f.label.length > MAX_LABEL) out.push(`${where}: label longer than ${MAX_LABEL} characters`);
    return out;
}

/** Problems of a whole scan: each item, and no item twice. */
export function checkScan(m: SiteModule, found: Found[], doc: Document): string[] {
    const out: string[] = [];
    const seen = new Map<Element, string>();
    for (const f of found) {
        out.push(...checkFound(m, f, doc));
        if (!f.container || !f.target) continue;
        const k = keyOf(f);
        const prev = seen.get(f.container);
        if (prev === k) out.push(`${f.kind} ${k}: found twice in the same container`);
        seen.set(f.container, k);
    }
    return out;
}

/**
 * Incremental modules (itemSelector + scanItem): the runtime looks at the
 * items one by one and at the page-level ones apart; both ways must find
 * the same targets as `scan` of the whole page.
 */
export function checkIncremental(m: SiteModule, doc: Document, url: URL, found: Found[]): string[] {
    if (!m.itemSelector || !m.scanItem) return [];
    const one: Found[] = [];
    for (const el of doc.querySelectorAll(m.itemSelector)) {
        const f = m.scanItem(el, url);
        if (f) one.push(f);
    }
    if (m.scanPage) one.push(...m.scanPage(doc, url));
    const a = found.map(keyOf).sort();
    const b = one.map(keyOf).sort();
    if (a.join('\n') === b.join('\n')) return [];
    return [`scanItem + scanPage find [${b.join(', ')}], scan finds [${a.join(', ')}]`];
}
