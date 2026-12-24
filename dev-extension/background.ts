// SPDX-License-Identifier: MIT
// The background of the developer extension. It reads scores from one
// public node for the content script, and tells it when a new build is on
// disk. There is no wallet here: nothing to unlock, sign or send.
import { api } from './api';
import { Scores, type Target } from './scores';

/** The build this file is of, and the node to read (put in by scripts/dev-extension.mjs). */
declare const __LOTUS_DEV_BUILD__: string;
declare const __LOTUS_DEV_NODE__: string;

const TIMEOUT_MS = 10_000;

async function getJson(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
    const r = await fetch(`${__LOTUS_DEV_NODE__}/api/v1/${path}`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
    return { status: r.status, body: await r.json().catch(() => null) };
}

const scores = new Scores((path) => getJson(path));

/** How the node reads a script (its dry run: nothing is recorded, nothing is sent to the network). */
async function decode(script: string): Promise<unknown> {
    const r = await getJson('social/decode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ script }) });
    return (r.body as { outputs?: Array<{ vote?: unknown }> } | null)?.outputs?.[0]?.vote ?? null;
}

/** The build on disk: scripts/dev-extension.mjs writes build.json last. */
async function buildOnDisk(): Promise<string | null> {
    try {
        return String(((await (await fetch(api.runtime.getURL('build.json'), { cache: 'no-store' })).json()) as { build?: unknown }).build);
    } catch {
        return null; // being written
    }
}

async function answer(m: { t?: string; targets?: Target[]; target?: Target; script?: string }): Promise<unknown> {
    switch (m?.t) {
        case 'cs:scores':
            return { scores: await scores.views(Array.isArray(m.targets) ? m.targets.slice(0, 40) : []) };
        case 'dev:score':
            return m.target ? scores.score(m.target) : null;
        case 'dev:decode':
            return typeof m.script === 'string' && /^([0-9a-f]{2}){1,223}$/.test(m.script) ? decode(m.script) : null;
        case 'dev:build': {
            const build = await buildOnDisk();
            const reload = build !== null && build !== __LOTUS_DEV_BUILD__;
            if (reload) setTimeout(() => api.runtime.reload(), 100); // (after this answer)
            return { reload };
        }
    }
    return null;
}

api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== api.runtime.id) return;
    answer(msg as Parameters<typeof answer>[0]).then(reply, () => reply(null));
    return true; // the answer comes later
});
