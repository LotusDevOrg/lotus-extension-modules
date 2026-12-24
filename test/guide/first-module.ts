// SPDX-License-Identifier: MIT
// @vitest-environment node
// docs/first-module.md, followed to the letter in a copy of the repository (npm run test:guide):
// the scaffold, the files it gives, the checks, the developer extension.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newModule } from '../../scripts/new-module.mjs';

const ROOT = path.resolve(__dirname, '../..');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs/first-module.md'), 'utf8');
const MINUTES = 60_000;

/** The code block the guide gives for a file ("`<file>` … with:"). */
function block(file: string): string {
    const m = new RegExp('`' + file.replace(/[.]/g, '\\.') + '`[^`]*?with:\\n\\n```[a-z]+\\n([\\s\\S]*?)```\\n').exec(GUIDE);
    if (!m) throw new Error(`docs/first-module.md: no text for ${file}`);
    return m[1];
}

/** A copy of the whole repository, with the packages of this one. */
function copy(): string {
    const to = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-guide-')));
    for (const f of fs.readdirSync(ROOT)) if (!['.git', 'node_modules', 'dist'].includes(f)) fs.cpSync(path.join(ROOT, f), path.join(to, f), { recursive: true });
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(to, 'node_modules'), 'junction');
    return to;
}

let dir: string;
beforeAll(() => {
    dir = copy();
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) => runIn(dir, ...args);
function runIn(cwd: string, ...args: string[]): string {
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
    for (const k of Object.keys(env)) if (/^VITEST|^VITE_|^TEST$|^LOTUS_/.test(k)) delete env[k];
    const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env });
    if (r.status !== 0) throw new Error(`${args.join(' ')}: exit ${r.status}\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
}
const vitest = (...files: string[]) => run('node_modules/vitest/vitest.mjs', 'run', ...files);

describe('docs/first-module.md', () => {
    it('the scaffold passes the checks as it is', () => {
        run('scripts/new-module.mjs', 'telegram', '--site', 'https://t.me');
        run('scripts/lint.mjs');
        expect(vitest('test/contract.test.ts', 'test/telegram.test.ts')).toMatch(/2 passed/);
        expect(() => run('scripts/new-module.mjs', 'telegram')).toThrow(/exists already/);
    }, 2 * MINUTES);

    it('its Telegram module passes the checks and builds', () => {
        for (const f of ['src/modules/telegram.ts', 'test/fixtures/telegram/example.html', 'test/telegram.test.ts']) fs.writeFileSync(path.join(dir, f), block(f));
        run('scripts/update-expected.mjs');
        const { found } = JSON.parse(fs.readFileSync(path.join(dir, 'test/fixtures/telegram/example.expected.json'), 'utf8'));
        expect(found.map((f: { key: string }) => f.key)).toEqual(['telegram/-1001234567890/41', 'telegram/-1001234567890/42']);
        run('scripts/lint.mjs');
        run('node_modules/typescript/bin/tsc', '--noEmit');
        vitest('test/contract.test.ts', 'test/telegram.test.ts');
        expect(run('scripts/dev-extension.mjs', '--module', 'telegram', '--once')).toContain('built Telegram (public channels), for https://t.me/s/*');
    }, 3 * MINUTES);

    it('a new network: green from the scaffold to the pull request, and refused by the release step', () => {
        const NOTICE = 'ameblo has no network number yet: maintainers assign it in the issue';
        expect(run('scripts/new-module.mjs', 'ameblo', '--site', 'https://ameblo.jp')).toContain(NOTICE);
        // What `npm run check` runs, on everything in the repository.
        run('scripts/lint.mjs');
        run('node_modules/typescript/bin/tsc', '--noEmit');
        run('scripts/update-expected.mjs');
        vitest();
        run('scripts/build-playground.mjs');
        expect(run('scripts/networks.mjs')).toContain(NOTICE);
        run('scripts/dev-extension.mjs', '--module', 'ameblo', '--once');
        // Its other mistakes are still found.
        const file = path.join(dir, 'src/modules/ameblo.ts');
        const text = fs.readFileSync(file, 'utf8');
        fs.writeFileSync(file, text.replace("matches: ['https://ameblo.jp/*']", "matches: ['https://other.example/*']"));
        expect(() => vitest('test/contract.test.ts')).toThrow(/not covered by any match pattern/);
        fs.writeFileSync(file, text);
        // The maintainers' release step.
        expect(() => run('scripts/networks.mjs', '--release')).toThrow(new RegExp(NOTICE));
    }, 4 * MINUTES);

    // No test, list or text of the repository may count on the modules it has today.
    it('one new module, nothing written yet: the real `npm run check` is green', () => {
        const npm = process.env.npm_execpath;
        if (!npm) throw new Error('start it with: npm run test:guide');
        const fresh = copy();
        try {
            runIn(fresh, npm, 'run', 'new-module', '--', 'ameblo', '--site', 'https://ameblo.jp');
            // The notice is of the last step: the ones before it passed.
            expect(runIn(fresh, npm, 'run', 'check')).toContain('ameblo has no network number yet: maintainers assign it in the issue');
        } finally {
            fs.rmSync(fresh, { recursive: true, force: true });
        }
    }, 4 * MINUTES);

    it('refuses a name or a site that cannot be one, and writes nothing', () => {
        const before = fs.readdirSync(path.join(dir, 'src/modules')).sort();
        for (const name of ['../x', 'X', 'a', 'a b', 'index', 'a--b', 'a-']) expect(() => newModule(name, undefined, dir), name).toThrow();
        for (const site of ['http://a.example', 'https://a.example/x', "https://a.example'", 'a.example']) expect(() => newModule('other', site, dir), site).toThrow();
        expect(fs.readdirSync(path.join(dir, 'src/modules')).sort()).toEqual(before);
    });
});
