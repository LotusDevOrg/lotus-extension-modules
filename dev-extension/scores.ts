// SPDX-License-Identifier: MIT
// Scores, read from a public Lotus node (no account, no wallet).
//
// A node answers zeros, with HTTP 200, for a network it has no name for.
// Those zeros are not a count, so the list of the networks the node knows
// is read first (GET social/platforms) and a network outside it is said to
// be unknown. No answer from the node is "not read", never zero.
import type { Found } from './runtime/modules/types';
import { entityId } from './script';

export type Target = Found['target'];

export type Score =
    | { state: 'read'; up: number; down: number; ranking: number }
    /** The node has no name for this network yet: no count exists. */
    | { state: 'unknown-network' }
    /** The node did not answer, or not with a score. */
    | { state: 'not-read'; why: string };

/** The view of an item's votes the button runtime takes (cs:scores). */
export interface CountView {
    up: number;
    down: number;
    ranking: number;
    pendingUp: number;
    pendingDown: number;
    pendingRanking: number;
    at: number;
    known?: boolean;
    listed?: boolean;
}

export type GetJson = (path: string) => Promise<{ status: number; body: unknown }>;

const PLATFORMS_TTL_MS = 5 * 60_000;
const SCORE_TTL_MS = 60_000;
const PARALLEL = 6;
const CACHE_MAX = 2000;

export function keyOf(t: Target): string {
    if (t.platform === 'entity') return `entity/${t.key}`;
    return `${t.platform}/${t.profile}${t.post ? '/' + t.post : ''}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export class Scores {
    private platforms: { at: number; names: Promise<Set<string>> } | null = null;
    private cache = new Map<string, { at: number; score: Score }>();

    constructor(private readonly get: GetJson, private readonly now: () => number = Date.now) {}

    /** The names of the networks the node knows. Rejects when the node does not say. */
    known(): Promise<Set<string>> {
        if (this.platforms && this.now() - this.platforms.at < PLATFORMS_TTL_MS) return this.platforms.names;
        const names = this.get('social/platforms').then((r) => {
            const list = (r.body as { platforms?: Array<{ name?: unknown }> } | null)?.platforms;
            if (r.status !== 200 || !Array.isArray(list)) throw new Error(`the node did not list its networks (HTTP ${r.status})`);
            return new Set(list.map((p) => String(p?.name)));
        });
        const entry = { at: this.now(), names };
        this.platforms = entry;
        names.catch(() => {
            if (this.platforms === entry) this.platforms = null; // asked again next time
        });
        return names;
    }

    async score(t: Target): Promise<Score> {
        const key = keyOf(t);
        const had = this.cache.get(key);
        if (had && this.now() - had.at < SCORE_TTL_MS) return had.score;
        let score: Score;
        try {
            score = (await this.known()).has(t.platform) ? await this.read(t) : { state: 'unknown-network' };
        } catch (e) {
            score = { state: 'not-read', why: e instanceof Error ? e.message : String(e) };
        }
        if (score.state !== 'not-read') {
            this.cache.delete(key);
            this.cache.set(key, { at: this.now(), score });
            if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
        }
        return score;
    }

    private async read(t: Target): Promise<Score> {
        let path: string;
        if (t.platform === 'entity') path = `entity/${await entityId(t.key)}`;
        else path = `social/${encodeURIComponent(t.platform)}/${encodeURIComponent(t.profile)}${t.post ? `/post/${encodeURIComponent(t.post)}?pageSize=1` : ''}`;
        const r = await this.get(path);
        if (r.status === 404) return { state: 'read', up: 0, down: 0, ranking: 0 }; // nobody voted on it yet
        if (r.status !== 200) return { state: 'not-read', why: `HTTP ${r.status}` };
        const o = r.body as { summary?: unknown; totals?: unknown } | null;
        const row = (t.platform === 'entity' ? o?.totals : t.post ? o?.summary : o) as { votesPositive?: unknown; votesNegative?: unknown; ranking?: unknown } | null | undefined;
        const [up, down, ranking] = [num(row?.votesPositive), num(row?.votesNegative), num(row?.ranking)];
        if (up === null || down === null || ranking === null) return { state: 'not-read', why: 'the answer holds no score' };
        return { state: 'read', up, down, ranking };
    }

    /** What the button runtime shows for these targets, by key. */
    async views(targets: Target[]): Promise<Record<string, CountView>> {
        const out: Record<string, CountView> = {};
        const queue = [...targets];
        const worker = async () => {
            for (let t = queue.shift(); t; t = queue.shift()) out[keyOf(t)] = viewOf(await this.score(t), this.now());
        };
        await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
        return out;
    }
}

/** A score as the buttons show it: a count, "–" for a network the node does not know, a loading mark when nothing was read. */
export function viewOf(s: Score, at: number): CountView {
    const none = { up: 0, down: 0, ranking: 0, pendingUp: 0, pendingDown: 0, pendingRanking: 0, at };
    if (s.state === 'read') return { ...none, up: s.up, down: s.down, ranking: s.ranking, known: true };
    if (s.state === 'unknown-network') return { ...none, listed: false };
    return { ...none, known: false };
}

/** A score in the panel's words. `numbered`: the network has a number, so votes on it can exist. */
export function scoreText(s: Score | null, numbered: boolean): string {
    if (!s) return 'not read: the background did not answer';
    if (s.state === 'unknown-network') return `This network is not known by the node yet: ${numbered ? 'it has no count.' : 'it has no number, so there are no votes to count.'}`;
    if (s.state === 'not-read') return `not read: ${s.why}`;
    return `${s.up} for, ${s.down} against, score ${(s.ranking / 1e6).toLocaleString('en-US')} XPI`;
}
