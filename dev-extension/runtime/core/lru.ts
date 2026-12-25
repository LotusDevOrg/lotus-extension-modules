// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// A bounded map with an age: least recently used entries go first when it
// is full, entries older than `ttlMs` read as stale (still there, so a
// caller can show the old value while it asks for a new one).
//
// Used for the RANK counts: the background's snapshots of the node's
// answers (shared by every tab) and the content script's per-item state.
export interface LruEntry<V> {
    value: V;
    at: number;
}

export class LruTtl<K, V> {
    private map = new Map<K, LruEntry<V>>();

    constructor(
        readonly max: number,
        readonly ttlMs: number,
        private readonly now: () => number = Date.now,
    ) {
        if (!(max > 0)) throw new Error('LruTtl: max must be > 0');
    }

    get size(): number {
        return this.map.size;
    }

    /** The value (fresh or stale), and marks it recently used. */
    get(k: K): V | undefined {
        const e = this.map.get(k);
        if (!e) return undefined;
        this.map.delete(k);
        this.map.set(k, e);
        return e.value;
    }

    /** The entry without touching its place. */
    peek(k: K): LruEntry<V> | undefined {
        return this.map.get(k);
    }

    has(k: K): boolean {
        return this.map.has(k);
    }

    /** Older than the TTL, or missing. */
    isStale(k: K, ttl = this.ttlMs): boolean {
        const e = this.map.get(k);
        return !e || this.now() - e.at >= ttl;
    }

    set(k: K, value: V, at = this.now()): this {
        this.map.delete(k);
        this.map.set(k, { value, at });
        while (this.map.size > this.max) {
            const oldest = this.map.keys().next().value as K;
            this.map.delete(oldest);
        }
        return this;
    }

    delete(k: K): boolean {
        return this.map.delete(k);
    }

    clear(): void {
        this.map.clear();
    }

    /** Drop the entries older than `olderThanMs` (default: the TTL). Returns how many. */
    prune(olderThanMs = this.ttlMs): number {
        const t = this.now();
        let n = 0;
        for (const [k, e] of this.map) {
            if (t - e.at >= olderThanMs) {
                this.map.delete(k);
                n++;
            }
        }
        return n;
    }

    keys(): IterableIterator<K> {
        return this.map.keys();
    }

    entries(): Array<[K, LruEntry<V>]> {
        return [...this.map.entries()];
    }
}
