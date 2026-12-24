// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// Scheduling of the content script's work on a busy page (X): nothing runs
// in a loop over the whole page, nothing runs longer than a slice of a
// frame, and work that can wait waits for the browser to be idle.
//
// - WorkQueue: items (elements to decorate) deduplicated, processed in
//   slices of `budgetMs`; what is left goes to the next slot (idle callback
//   or a short timeout). `drainNow` runs a slice at once (in the
//   MutationObserver callback, before the page paints: no pop-in).
// - Pump: a coalescing timer with one call in flight at a time (the count
//   requests) and a minimum gap between calls.
//
// Clocks and timers are injectable (tests run on fake timers).

export interface Deadline {
    timeRemaining(): number;
    didTimeout?: boolean;
}

export interface Timers {
    now(): number;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(h: unknown): void;
    /** requestIdleCallback when the browser has it. */
    idle?: (fn: (d: Deadline) => void, opts: { timeout: number }) => unknown;
    cancelIdle?: (h: unknown) => void;
}

/** The page's timers (idle callbacks where they exist: Chrome, Firefox; Safari falls back to timeouts). */
export function pageTimers(win?: (Window & typeof globalThis) | null): Timers {
    const w = win ?? (typeof window !== 'undefined' ? window : undefined);
    const ric = w && typeof w.requestIdleCallback === 'function' ? w.requestIdleCallback.bind(w) : undefined;
    const cic = w && typeof w.cancelIdleCallback === 'function' ? w.cancelIdleCallback.bind(w) : undefined;
    return {
        now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
        idle: ric ? (fn, opts) => ric(fn as IdleRequestCallback, opts) : undefined,
        cancelIdle: cic ? (h) => cic(h as number) : undefined,
    };
}

export class WorkQueue<T> {
    private items = new Set<T>();
    private handle: unknown = null;
    private handleIsIdle = false;
    /** For the perf report and tests. */
    stats = { processed: 0, slices: 0, deferred: 0 };

    constructor(
        private readonly run: (item: T) => void,
        private readonly timers: Timers,
        /** Longest slice, ms. */
        private readonly budgetMs = 6,
        /** An idle slot is waited for at most this long. */
        private readonly idleTimeoutMs = 120,
    ) {}

    get size(): number {
        return this.items.size;
    }

    add(item: T): void {
        this.items.add(item);
    }

    /** Process what fits in one slice now; schedule the rest. */
    drainNow(): void {
        this.slice(this.budgetMs);
        if (this.items.size) this.schedule();
    }

    /** Process everything now (start-up, tests). */
    flush(): void {
        this.cancel();
        this.slice(Infinity);
    }

    /** Schedule a slice in the next idle slot (or after a short timeout). */
    schedule(): void {
        if (this.handle !== null || !this.items.size) return;
        if (this.timers.idle) {
            this.handleIsIdle = true;
            this.handle = this.timers.idle((d) => {
                this.handle = null;
                // An idle callback tells how long the browser can give; at least a small slice.
                this.slice(Math.max(2, Math.min(this.budgetMs * 2, d.timeRemaining())));
                if (this.items.size) {
                    this.stats.deferred++;
                    this.schedule();
                }
            }, { timeout: this.idleTimeoutMs });
        } else {
            this.handleIsIdle = false;
            this.handle = this.timers.setTimeout(() => {
                this.handle = null;
                this.slice(this.budgetMs);
                if (this.items.size) {
                    this.stats.deferred++;
                    this.schedule();
                }
            }, 16);
        }
    }

    cancel(): void {
        if (this.handle === null) return;
        if (this.handleIsIdle) this.timers.cancelIdle?.(this.handle);
        else this.timers.clearTimeout(this.handle);
        this.handle = null;
    }

    clear(): void {
        this.cancel();
        this.items.clear();
    }

    private slice(budget: number): void {
        if (!this.items.size) return;
        this.stats.slices++;
        const t0 = this.timers.now();
        for (const it of this.items) {
            this.items.delete(it);
            try {
                this.run(it);
            } catch {
                /* one item's failure never stops the others */
            }
            this.stats.processed++;
            if (this.timers.now() - t0 >= budget) break;
        }
    }
}

/**
 * A coalescing pump: `kick(ms)` asks for a call after `ms` (the earliest
 * asked wins), never two calls at once, at least `minGapMs` between two
 * starts. The call returns whether more work is left (then it runs again).
 */
export class Pump {
    private timer: unknown = null;
    private dueAt = Infinity;
    private running = false;
    private again = false;
    private lastStart = -Infinity;

    constructor(
        private readonly call: () => Promise<boolean>,
        private readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'> & { now(): number },
        private readonly minGapMs = 150,
    ) {}

    kick(ms: number): void {
        if (this.running) {
            this.again = true;
            return;
        }
        const now = this.timers.now();
        const at = Math.max(now + Math.max(0, ms), this.lastStart + this.minGapMs);
        if (this.timer !== null && at >= this.dueAt) return;
        if (this.timer !== null) this.timers.clearTimeout(this.timer);
        this.dueAt = at;
        this.timer = this.timers.setTimeout(() => void this.fire(), at - now);
    }

    get busy(): boolean {
        return this.running;
    }

    stop(): void {
        if (this.timer !== null) this.timers.clearTimeout(this.timer);
        this.timer = null;
        this.dueAt = Infinity;
        this.again = false;
    }

    private async fire(): Promise<void> {
        this.timer = null;
        this.dueAt = Infinity;
        this.running = true;
        this.again = false;
        this.lastStart = this.timers.now();
        let more = false;
        try {
            more = await this.call();
        } catch {
            more = false;
        } finally {
            this.running = false;
        }
        if (more || this.again) this.kick(0);
    }
}
