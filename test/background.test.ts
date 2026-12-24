// SPDX-License-Identifier: MIT
// @vitest-environment node
// The background of the developer extension: whom it answers, and every
// request it makes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NODE = 'https://node.example';
const OWN = { id: 'this-extension' };
type Listener = (msg: unknown, sender: { id?: string }, reply: (v: unknown) => void) => boolean | void;

let asked: string[];
let listener: Listener;

beforeEach(async () => {
    asked = [];
    vi.resetModules();
    vi.stubGlobal('__LOTUS_DEV_BUILD__', 'one');
    vi.stubGlobal('__LOTUS_DEV_NODE__', NODE);
    vi.stubGlobal('browser', undefined);
    vi.stubGlobal('chrome', {
        runtime: { ...OWN, getURL: (p: string) => `extension:/${p}`, reload: () => {}, sendMessage: async () => null, onMessage: { addListener: (fn: Listener) => { listener = fn; } } },
    });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        asked.push(`${init?.method ?? 'GET'} ${url}`);
        const body = url.endsWith('/platforms') ? { platforms: [{ id: 1, name: 'twitter' }] } : url.endsWith('build.json') ? { build: 'one' } : { ranking: 0, votesPositive: 0, votesNegative: 0 };
        return { status: 200, json: async () => body };
    });
    await import('../dev-extension/background');
});
afterEach(() => vi.unstubAllGlobals());

const answer = (msg: unknown, sender: { id?: string } = OWN) => new Promise((resolve) => {
    if (listener(msg, sender, resolve) !== true) resolve('not answered');
});
const jack = { platform: 'twitter', profile: 'jack' };

describe('the background', () => {
    it('asks nothing when it starts', async () => {
        await new Promise((r) => setTimeout(r, 20));
        expect(asked).toEqual([]);
    });

    it('asks the node for scores and for how it reads a script, its own files for the build, and nothing else', async () => {
        await answer({ t: 'dev:score', target: jack });
        await answer({ t: 'cs:scores', targets: [jack] });
        await answer({ t: 'dev:decode', script: '6a0452414e4b' });
        await answer({ t: 'dev:decode', script: 'not a script' });
        await answer({ t: 'dev:build' });
        await answer({ t: 'cs:vote', target: jack });
        await answer(null);
        expect(asked).toEqual([`GET ${NODE}/api/v1/social/platforms`, `GET ${NODE}/api/v1/social/twitter/jack`, `POST ${NODE}/api/v1/social/decode`, 'GET extension:/build.json']);
    });

    it('answers this extension only', async () => {
        for (const sender of [{ id: 'another-extension' }, {}]) for (const t of ['dev:score', 'cs:scores', 'dev:decode', 'dev:build']) {
            expect(await answer({ t, target: jack, targets: [jack], script: '6a' }, sender), t).toBe('not answered');
        }
        expect(asked).toEqual([]);
        expect(await answer({ t: 'dev:build' })).toEqual({ reload: false });
    });
});
