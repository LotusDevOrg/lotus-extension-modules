// SPDX-License-Identifier: MIT
// @vitest-environment node
// A module added the way the guide says (doc/SITE-MODULES.md, "Adding a
// module") passes the whole check: nothing in the lint, the types, the tests
// or the playground knows which modules are here. The module, its saved page
// and its test are the ones the guide shows.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
/** The code blocks of a page, from a heading to the next one of its level. */
const blocks = (file: string, heading: string, lang: string) => {
    const text = read(file);
    const from = text.indexOf(`\n${heading}\n`);
    expect(from, `${file}: ${heading}`).toBeGreaterThan(0);
    const level = heading.slice(0, heading.indexOf(' ') + 1);
    const to = text.indexOf(`\n${level}`, from + heading.length + 1);
    // A block inside a list is indented with it.
    return [...text.slice(from, to < 0 ? undefined : to).matchAll(/^( *)```(\w+)\n([\s\S]*?)^\1```/gm)].filter((m) => m[2] === lang).map((m) => m[3].replaceAll(new RegExp(`^${m[1]}`, 'gm'), ''));
};

// In the copy this test makes, it does not run again.
describe.skipIf(process.env.LOTUS_NEW_MODULE === '1')('a module added by the guide', () => {
    it('passes npm run check, and is left out of the build by name', { timeout: 900_000 }, () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-new-module-'));
        // Its own run of the tests: nothing of this one.
        const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VITEST|NODE_ENV$|TEST$)/.test(k))), LOTUS_NEW_MODULE: '1' };
        const run = (more: Record<string, string>, ...args: string[]) => {
            const r = spawnSync('npm', ['run', '--silent', ...args], { cwd: dir, env: { ...env, ...more }, encoding: 'utf8' });
            expect(r.status, `npm run ${args.join(' ')}\n${r.stdout.slice(-6000)}\n${r.stderr.slice(-3000)}`).toBe(0);
            return r.stdout;
        };
        try {
            const kept = (from: string) => !['node_modules', 'dist', '.git', 'coverage'].includes(path.relative(ROOT, from).split(path.sep)[0]);
            fs.cpSync(ROOT, dir, { recursive: true, filter: kept });
            fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
            const put = (file: string, text: string) => {
                fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
                fs.writeFileSync(path.join(dir, file), text);
            };

            // Steps 1 to 3 of the guide.
            const GUIDE = ['doc/SITE-MODULES.md', '## Adding a module'] as const;
            const [page] = blocks(...GUIDE, 'html');
            const [test] = blocks(...GUIDE, 'ts');
            put('src/modules/skylog.ts', blocks('doc/MIGRATE-1-TO-2.md', '## After', 'ts')[0]);
            put('test/fixtures/skylog/home.html', page);
            put('test/skylog.test.ts', test);
            const index = 'src/modules/index.ts';
            const listed = read(index).replace(/^import /m, "import { skylog } from './skylog';\nimport ").replace(/(MODULES: readonly SiteModule\[\] = \[[^\]]*)\]/, '$1, skylog]');
            expect(listed).toContain(', skylog];');
            put(index, listed);

            // Written by the tests, and what the guide says it is.
            run({ LOTUS_UPDATE_EXPECTED: '1' }, 'test', '--', 'test/contract.test.ts');
            const [expected] = blocks('doc/MIGRATE-1-TO-2.md', '## After', 'json');
            expect(JSON.parse(fs.readFileSync(path.join(dir, 'test/fixtures/skylog/home.expected.json'), 'utf8'))).toEqual(JSON.parse(expected));

            run({}, 'check');
            expect(run({}, 'lint', '--', '--release')).toContain('skylog: no network number yet, not in this build\n');
            // The saved pages of the other modules give what they gave before.
            for (const f of execFileSync('find', ['test/fixtures', '-name', '*.expected.json'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')) expect(fs.readFileSync(path.join(dir, f), 'utf8'), f).toBe(read(f));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
