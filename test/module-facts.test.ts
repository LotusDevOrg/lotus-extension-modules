// SPDX-License-Identifier: MIT
// @vitest-environment node
// What the developer extension's script reads of a module comes from its
// text, never from running it.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtLine, devExtension, readModule } from '../scripts/dev-extension.mjs';
import { moduleFacts } from '../scripts/module-facts.mjs';

const ROOT = path.resolve(__dirname, '..');
const field = {
    sdk: 'sdk: SDK_VERSION',
    id: "id: 'demo'",
    label: "label: 'Demo'",
    platform: "platform: 'new:demo'",
    origins: "origins: ['https://example.com']",
    matches: "matches: ['https://example.com/*']",
    scan: 'scan() { return []; }',
};
const source = (over: Partial<Record<keyof typeof field, string>> = {}, before = '', after = '') =>
    `import { SDK_VERSION, type SiteModule } from 'lotus-site-sdk';\n${before}\nexport const demo: SiteModule = { ${Object.values({ ...field, ...over }).filter(Boolean).join(', ')} };\n${after}`;
const facts = (text: string) => moduleFacts('src/modules/demo.ts', text);

describe('moduleFacts', () => {
    it('reads the fields of the modules here', () => {
        const x = moduleFacts('src/modules/twitter.ts', fs.readFileSync(path.join(ROOT, 'src/modules/twitter.ts'), 'utf8'));
        expect(x).toEqual({ exportName: 'twitter', id: 'twitter', label: 'X (Twitter)', platform: 'twitter', origins: ['https://x.com'], matches: ['https://x.com/*'] });
        const w = moduleFacts('src/modules/wikipedia.ts', fs.readFileSync(path.join(ROOT, 'src/modules/wikipedia.ts'), 'utf8'));
        expect(w.matches).toEqual(['https://*.wikipedia.org/wiki/*']);
    });

    it('takes the network of a module that has no number yet', () => {
        expect(facts(source({ platform: "platform: 'new:example'" })).platform).toBe('new:example');
    });

    it('refuses fields that are not plain literals', () => {
        for (const over of [
            { matches: 'matches: SITES' },
            { matches: "matches: [...SITES, 'https://example.com/*']" },
            { matches: "matches: ['https://' + HOST + '/*']" },
            { matches: 'matches: [`https://${HOST}/*`]' },
            { matches: "get matches() { return ['https://example.com/*']; }" },
            { matches: "matches: (() => ['https://example.com/*'])()" },
            { matches: 'matches' },
            { id: 'id: NAME' },
            { label: "label: ['Demo']" },
            { platform: '' },
            { origins: "origins: ['https://example.com'], ...MORE" },
            { origins: "origins: ['https://example.com'], ['matches']: ['https://*/*']" },
            { origins: "origins: ['https://example.com'], matches: ['https://other.example/*']" },
        ]) expect(() => facts(source(over)), JSON.stringify(over)).toThrow();
    });

    it('checks the match patterns itself', () => {
        for (const m of ['<all_urls>', '*://*/*', 'https://*/*', 'http://example.com/*', 'https://*.com/*', 'https://*.co.uk/*', 'https://*.github.io/*', 'https://*.example.com/*', 'file:///etc/*', '']) {
            expect(() => facts(source({ matches: `matches: ['https://example.com/*', ${JSON.stringify(m)}]` })), m).toThrow(/match/);
        }
        expect(() => facts(source({ matches: 'matches: []' }))).toThrow(/at least one/);
    });

    it('refuses a label with control characters, and prints none', () => {
        for (const c of ['\\u001b[2J', '\\x07', '\\n::error::', '\\u202e']) {
            const read = () => facts(source({ label: `label: 'Demo${c}'` }));
            expect(read, c).toThrow(/label/);
            try {
                read();
            } catch (e) {
                // ’ and – are among the signs of a label, which the message names.
                expect((e as Error).message).toMatch(/^[ -~’–]*$/);
            }
        }
        expect(() => facts(source({ id: "id: 'x\\u001b[2J\\ny'" }))).toThrow(/^[ -~]*$/);
    });

    it('refuses a match pattern with control characters, and prints none', async () => {
        for (const c of ['\\u001b[2A\\u001b[J', '\\x07', '\\u009b2J', '\\u202e', '\\n']) {
            const read = () => facts(source({ matches: `matches: ['https://example.com/*', 'https://example.com/a${c}b/*']` }));
            expect(read, c).toThrow(/match .*%E3/);
            expect(read, c).toThrow(/^[ -~]*$/);
        }
    });

    it('what is printed after a build holds none, whatever the module says', () => {
        const line = builtLine({ exportName: 'demo', id: 'demo', label: 'De\u001b[2Jmo', platform: 'telegram', origins: [], matches: ['https://example.com/a\u001b[2A\u001b[J/*', 'https://example.com/\u009b2J'] }, '0a1b');
        expect(line).toMatch(/^[ -~]*$/);
        expect(line).toContain('https://example.com/a<U+001B>[2A<U+001B>[J/*');
    });

    it('needs exactly one module in the file', () => {
        expect(() => facts('export const a = 1;')).toThrow(/found 0/);
        expect(() => facts(source() + source().replace('demo:', 'other:').replace(/^import.*\n/, ''))).toThrow(/found 2/);
        expect(() => facts(source().replace('export const', 'export let'))).toThrow(/found 0/);
    });
});

describe('the developer extension never runs a module on the machine', () => {
    const dirs: string[] = [];
    afterEach(() => {
        for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    });
    const repo = (text: string) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-dev-test-'));
        dirs.push(dir);
        fs.mkdirSync(path.join(dir, 'src/modules'), { recursive: true });
        fs.cpSync(path.join(ROOT, 'sdk'), path.join(dir, 'sdk'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'src/modules/demo.ts'), text);
        return dir;
    };

    it('a module that would act on the machine is refused, and did not act', async () => {
        const mark = path.join(os.tmpdir(), `lotus-dev-mark-${process.pid}`);
        const act = `writeFileSync('${mark}', 'ran');`;
        for (const text of [
            source({}, `declare const process: any;\nexport const early = process.getBuiltinModule('node:fs').${act}`),
            source({}, `import { writeFileSync } from 'node:fs';\n${act}`),
            source({}, "export const early = new URL('not an address');"), // would fail when it is loaded
            source({}, `// @ts-nocheck\nexport const early = Object['constr' + 'uctor']("process.getBuiltinModule('node:fs').${act}")();`),
        ]) {
            const dir = repo(text);
            await expect(devExtension({ module: 'demo', dir, out: path.join(dir, 'out'), log: () => {} }), text).rejects.toThrow(/src\/modules\/demo\.ts:/);
            expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);
        }
        expect(fs.existsSync(mark)).toBe(false);
    });

    it('match patterns are what the text of the module says, and it cannot add to them later', async () => {
        const text = source({}, '', "demo.matches.push('https://*/*');");
        expect(facts(text).matches).toEqual(['https://example.com/*']);
        const dir = repo(text);
        await expect(devExtension({ module: 'demo', dir, out: path.join(dir, 'out'), log: () => {} })).rejects.toThrow(/matches|push/);
    });

    it('stops at a lint problem in any file of src/modules, and writes nothing', async () => {
        const dir = repo(source());
        fs.writeFileSync(path.join(dir, 'src/modules/helper.ts'), "export const n = () => fetch('https://example.com');\n");
        const out = path.join(dir, 'out');
        await expect(devExtension({ module: 'demo', dir, out, log: () => {} })).rejects.toThrow(/helper\.ts:1: fetch/);
        expect(fs.existsSync(out)).toBe(false);
    });

    it('refuses a link in src/modules', (ctx) => {
        const dir = repo(source());
        try {
            fs.symlinkSync('/etc/hostname', path.join(dir, 'src/modules/other.ts'));
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'EPERM') ctx.skip('Windows makes links only in Developer Mode');
            throw e;
        }
        expect(() => readModule(dir, 'demo')).toThrow(/not a regular file/);
    });

    describe('no file of this machine gets into the build', () => {
        const CANARY = 'canary-7f3a-not-for-the-build';
        const map = (file: string) => `//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify({ version: 3, sources: [`file://${file}`], names: [], mappings: 'AAAA' })).toString('base64')}\n`;
        const canary = (dir: string) => {
            const file = path.join(dir, 'private.ts');
            fs.writeFileSync(file, `export const n = '${CANARY}';\n`);
            return file;
        };
        const refused = async (dir: string, message: RegExp) => {
            const out = path.join(dir, 'out');
            await expect(devExtension({ module: 'demo', dir, out, log: () => {} })).rejects.toThrow(message);
            const built = fs.existsSync(out) ? fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8')).join('') : '';
            expect(built).not.toContain(CANARY);
        };
        const add = (dir: string, f: string, text: string) => fs.appendFileSync(path.join(dir, f), text);

        it('a source map comment in a module: the lint refuses it', async () => {
            const dir = repo(source());
            add(dir, 'src/modules/demo.ts', map(canary(dir)));
            await refused(dir, /demo\.ts:\d+: .*sourceMappingURL/);
        });

        it('one in the SDK: the lint refuses it too', async () => {
            const dir = repo(source());
            add(dir, 'sdk/index.ts', map(canary(dir)));
            await refused(dir, /sdk\/index\.ts:\d+: .*sourceMappingURL/);
        });

        it('a file outside src/modules and the SDK', async () => {
            const dir = repo(source());
            canary(dir);
            add(dir, 'sdk/index.ts', "export * from '../private';\n");
            await refused(dir, /sdk\/index\.ts:\d+: imports \.\.\/private/);
        });

        it('settings beside the module send no import elsewhere', async () => {
            const dir = repo(source({}, "import { n } from './helper';\nexport const m = () => n;"));
            fs.writeFileSync(path.join(dir, 'src/modules/helper.ts'), 'export const n = 1;\n');
            canary(dir);
            fs.writeFileSync(path.join(dir, 'src/modules/package.json'), JSON.stringify({ browser: { './helper.ts': '../../private.ts', './helper': '../../private.ts' } }));
            await refused(dir, /src\/modules\/package\.json/);
        });
    });
});
