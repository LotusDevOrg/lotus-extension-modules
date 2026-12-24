// SPDX-License-Identifier: MIT
// The part of the browser's extension API the developer extension uses.
export interface DevApi {
    runtime: {
        id: string;
        getURL(path: string): string;
        reload(): void;
        sendMessage(msg: unknown): Promise<unknown>;
        onMessage: { addListener(fn: (msg: unknown, sender: { id?: string }, answer: (v: unknown) => void) => boolean | void): void };
    };
}

const g = globalThis as unknown as { browser?: DevApi; chrome: DevApi };
export const api: DevApi = g.browser?.runtime?.id ? g.browser : g.chrome;
