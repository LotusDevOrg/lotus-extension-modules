// SPDX-License-Identifier: MIT
// @vitest-environment node
// The playground (npm run playground) shows pages somebody saved: its
// Content-Security-Policy is what keeps them from loading or running anything.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

describe('the playground', () => {
    execFileSync('node', ['scripts/build-playground.mjs'], { cwd: ROOT });
    const html = fs.readFileSync(path.join(ROOT, 'dist/playground/index.html'), 'utf8');

    it('one Content-Security-Policy, before anything it governs', () => {
        const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)];
        expect(metas).toHaveLength(1);
        expect(html.slice(0, metas[0].index)).toBe('<!doctype html>\n<!-- SPDX-License-Identifier: MIT -->\n<html lang="en">\n<head>\n<meta charset="utf-8">\n');
    });

    it('allows its own script and no other, inline styles, pictures held in the page, and nothing that loads or sends', () => {
        const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)![1];
        const scripts = [...html.matchAll(/<script(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g)];
        expect(scripts).toHaveLength(1);
        const hash = crypto.createHash('sha256').update(scripts[0][1], 'utf8').digest('base64');
        expect(policy.split('; ').sort()).toEqual(["base-uri 'none'", "default-src 'none'", "form-action 'none'", "frame-src 'self'", 'img-src data:', `script-src 'sha256-${hash}'`, "style-src 'unsafe-inline'"].sort());
    });

    it('the saved page runs no script: its frame is sandboxed without allow-scripts', () => {
        const frames = [...html.matchAll(/<iframe[^>]*>/g)].map((m) => m[0]);
        expect(frames).toHaveLength(1);
        expect(/sandbox="([^"]*)"/.exec(frames[0])?.[1]).toBe('allow-same-origin');
    });
});
