// SPDX-License-Identifier: MIT
// @vitest-environment node
// A module for a network without a number: a notice in `npm run check`, a
// refusal in the maintainers' release step (npm run check:release).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newModule } from '../scripts/new-module.mjs';
import { networks } from '../scripts/networks.mjs';
import { checkModule, networkNotice } from '../harness/check';
import { twitter } from '../src/modules/twitter';
import { wikipedia } from '../src/modules/wikipedia';

const ROOT = path.resolve(__dirname, '..');
const NOTICE = 'ameblo has no network number yet: maintainers assign it in the issue';

describe('a network without a number', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const repo = (change: (dir: string) => void = () => {}) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-release-'));
        dirs.push(dir);
        // A repository with one module, whatever modules this one has by now.
        fs.cpSync(path.join(ROOT, 'sdk'), path.join(dir, 'sdk'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'src/modules'), { recursive: true });
        fs.cpSync(path.join(ROOT, 'src/modules/twitter.ts'), path.join(dir, 'src/modules/twitter.ts'));
        fs.writeFileSync(path.join(dir, 'src/modules/index.ts'), "import { twitter } from './twitter';\nimport type { SiteModule } from 'lotus-site-sdk';\n\nexport const MODULES: SiteModule[] = [twitter];\n");
        change(dir);
        return networks(dir);
    };
    const edit = (dir: string, f: string, a: string, b: string) => {
        const file = path.join(dir, f);
        const text = fs.readFileSync(file, 'utf8');
        expect(text).toContain(a);
        fs.writeFileSync(file, text.replace(a, b));
    };

    it('is a notice, not a problem of the module', () => {
        const ameblo = { ...twitter, id: 'ameblo', platform: 'ameblo' as never };
        expect(checkModule(ameblo)).toEqual([]);
        expect(networkNotice(ameblo)).toBe(NOTICE);
        expect(networkNotice(twitter)).toBeNull();
        expect(networkNotice(wikipedia)).toBeNull();
    });

    it('is found from the text of the modules', () => {
        expect(repo()).toEqual({ notices: [], problems: [] });
        expect(repo((dir) => void newModule('ameblo', 'https://ameblo.jp', dir))).toEqual({ notices: [NOTICE], problems: [] });
    });

    it('a module the release step cannot read is a problem, never passed over', () => {
        const scaffold = (dir: string) => void newModule('ameblo', 'https://ameblo.jp', dir);
        for (const change of [
            (dir: string) => edit(dir, 'src/modules/ameblo.ts', "\n    platform: 'ameblo' as RankPlatform,", '\n    platform: NAME,'),
            (dir: string) => edit(dir, 'src/modules/ameblo.ts', 'export const ameblo: SiteModule = {', 'const hidden = {'),
            (dir: string) => edit(dir, 'src/modules/index.ts', ', ameblo]', ', { ...ameblo }]'),
            (dir: string) => edit(dir, 'src/modules/index.ts', "import { ameblo } from './ameblo';", "import { ameblo } from '../ameblo';"),
            (dir: string) => edit(dir, 'src/modules/index.ts', ', ameblo]', ', ...[ameblo]]'),
            (dir: string) => edit(dir, 'src/modules/index.ts', 'export const MODULES', 'export const OTHERS'),
        ]) {
            expect(repo((dir) => { scaffold(dir); change(dir); }).problems, change.toString()).not.toEqual([]);
        }
    });
});
