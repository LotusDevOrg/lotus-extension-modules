// SPDX-License-Identifier: MIT
// @vitest-environment node
// What goes into the extension (npm run lint -- --release, scripts/listed.mjs):
// the list of the modules, those that are left out because their network has
// no number yet, and the files each module is made of.
//
// All but one of these tests run on a small tree of their own (TREE), with two
// made-up modules: a module added to this repository changes nothing here.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDomain } from 'tldts';
import { SUBDOMAINS } from '../harness/description.mjs';
import { lintSource, releaseCheck } from '../scripts/lint.mjs';
import { listedModules } from '../scripts/listed.mjs';

const ROOT = path.resolve(__dirname, '..');
/** The module of the guide for a network without a number: doc/MIGRATE-1-TO-2.md, "After". */
const SKYLOG = [...fs.readFileSync(path.join(ROOT, 'doc/MIGRATE-1-TO-2.md'), 'utf8').matchAll(/```ts\n([\s\S]*?)```/g)][1][1];
/** The same module under another name, for a network that works. */
const working = (name: string, platform: string, host: string) => SKYLOG.replaceAll('skylog.example', host).replace("'new:skylog'", `'${platform}'`).replaceAll('Skylog', `The ${name}`).replaceAll('skylog', name);
const INDEX = `import { first } from './first';
import { second } from './second';
import type { SiteModule } from 'lotus-site-sdk';

export const MODULES: readonly SiteModule[] = [first, second];
`;
const TREE: Record<string, string> = { 'src/modules/index.ts': INDEX, 'src/modules/first.ts': working('first', 'twitter', 'x.com'), 'src/modules/second.ts': working('second', 'telegram', 't.me') };

/** The tree, with some of its files changed: `f` works in it. */
function inTree<T>(change: Record<string, (text: string) => string | null>, f: (dir: string) => T): T {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-lint-'));
    try {
        fs.cpSync(path.join(ROOT, 'sdk'), path.join(dir, 'sdk'), { recursive: true });
        const write = (file: string, text: string) => {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            fs.writeFileSync(path.join(dir, file), text);
        };
        for (const [file, text] of Object.entries(TREE)) write(file, text);
        for (const [file, to] of Object.entries(change)) {
            const p = path.join(dir, file);
            const text = to(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
            if (text === null) fs.rmSync(p, { force: true });
            else write(file, text);
        }
        return f(dir);
    } finally {
        fs.rmSync(dir, { recursive: true });
    }
}

describe('the list of the modules (src/modules/index.ts)', () => {
    const of = (text: string) => inTree({}, (dir) => lintSource('src/modules/index.ts', text, dir).map((p) => p.message).join('\n'));

    it('is there, and written out: another program reads it', () => {
        expect(of(INDEX)).toBe('');
        for (const list of ['[...ALL]', '[first].concat(second)', 'all()', '[first, { ...second }]', '[first, null]', '[first, other]']) expect(of(INDEX.replace('[first, second]', list)), list).toMatch(/MODULES/);
        expect(of('export const OTHER = 1;')).toMatch(/MODULES/);
        expect(of(INDEX.replace('MODULES: readonly SiteModule[]', 'MODULES'))).toMatch(/MODULES/);
    });
});

describe('npm run lint -- --release: what goes into the extension', () => {
    const NOTICE = 'skylog: no network number yet, not in this build';
    const release = (change: Record<string, (text: string) => string | null>) =>
        inTree(change, (dir) => {
            const { problems, skipped } = releaseCheck(dir);
            return { problems: problems.join('\n'), skipped };
        });
    const listed = { 'src/modules/index.ts': (t: string) => t.replace('[first, second]', '[first, second, skylog]').replace('import { first }', "import { skylog } from './skylog';\nimport { first }"), 'src/modules/skylog.ts': () => SKYLOG };

    it('this repository, whatever modules are in it', () => {
        const { problems, skipped } = releaseCheck(ROOT);
        expect(problems).toEqual([]);
        for (const line of skipped) expect(line).toMatch(/^[a-z0-9-]+: .* in this build\.?$/);
    });
    it('the tree of these tests, with nothing left out', () => {
        expect(release({})).toEqual({ problems: '', skipped: [] });
    });

    it('a merged module of a network without a number is left out by name, and stops nothing else', () => {
        expect(release(listed)).toEqual({ problems: '', skipped: [NOTICE] });
        // A fix of another module goes out all the same.
        expect(release({ ...listed, 'src/modules/first.ts': (t) => t.replaceAll('a.date[href]', 'a.time[href]') })).toEqual({ problems: '', skipped: [NOTICE] });
        expect(release({ ...listed, 'src/modules/skylog.ts': () => SKYLOG.replace("'new:skylog'", "'new:youtube'") }).skipped).toEqual(['youtube: a number is reserved for it; votes start once a released node shows them. Not in this build.']);
    });

    it('nothing of a module that is left out reaches one that is built', () => {
        const uses = (t: string) => t.replace("from 'lotus-site-sdk';", "from 'lotus-site-sdk';\nimport { skylog } from './skylog';").replace('function postOf(', 'export const other = () => skylog.id;\nfunction postOf(');
        expect(release({ ...listed, 'src/modules/first.ts': uses }).problems).toMatch(/first\.ts.*skylog\.ts.*file of its own/);
        // Through another file too.
        const through = { ...listed, 'src/modules/shared.ts': () => "import { skylog } from './skylog';\nexport const name = () => skylog.id;\n", 'src/modules/first.ts': (t: string) => uses(t).replace("import { skylog } from './skylog'", "import { name } from './shared'").replace('skylog.id', 'name()') };
        expect(release(through).problems).toMatch(/first\.ts.*skylog\.ts.*file of its own/);
        expect(release({ ...through, 'src/modules/shared.ts': () => "export const name = () => 'a';\n" })).toEqual({ problems: '', skipped: [NOTICE] });
    });

    it('nor its types: the file they are in is not in the build', () => {
        const types = (from: string) => ({ 'src/modules/first.ts': (t: string) => t.replace("from 'lotus-site-sdk';", `from 'lotus-site-sdk';\nimport type { Entry } from '${from}';`).replace('function postOf(', 'export const other = (e: Entry) => e.postId;\nfunction postOf(') });
        const ENTRY = 'export interface Entry { postId: string }\n';
        const own = (t: string) => `${listed['src/modules/skylog.ts']()}${t}`;
        expect(release({ ...listed, 'src/modules/skylog.ts': () => own(ENTRY), ...types('./skylog') }).problems).toMatch(/first\.ts.*skylog\.ts.*file of its own/);
        // Through another file, and the same when the types are in a file of their own.
        expect(release({ ...listed, 'src/modules/skylog.ts': () => own(ENTRY), 'src/modules/shared.ts': () => "import type { Entry as Own } from './skylog';\nexport type Entry = Own;\n", ...types('./shared') }).problems).toMatch(/first\.ts.*skylog\.ts.*file of its own/);
        expect(release({ ...listed, 'src/modules/shared.ts': () => ENTRY, ...types('./shared') })).toEqual({ problems: '', skipped: [NOTICE] });
    });

    describe('an import leads where the compiler and the bundler go', () => {
        /** The first module uses `name` from `from`. */
        const x = (from: string, name = 'skylog', call = 'skylog.id') => ({ 'src/modules/first.ts': (t: string) => t.replace("from 'lotus-site-sdk';", `from 'lotus-site-sdk';\nimport { ${name} } from '${from}';`).replace('function postOf(', `export const other = () => ${call};\nfunction postOf(`) });
        const NAME = "import { skylog } from './skylog';\nexport const name = () => skylog.id;\n";
        const USES = /first\.ts.*skylog.*file of its own/;

        it('written with .js', () => {
            expect(release({ ...listed, ...x('./skylog.js') }).problems).toMatch(USES);
            expect(release({ ...listed, ...x('./shared.js', 'name', 'name()'), 'src/modules/shared.ts': () => NAME.replace("'./skylog'", "'./skylog.js'") }).problems).toMatch(USES);
        });

        it('in a folder: from the file that imports', () => {
            // ./skylog is another file in the folder than beside the first module.
            expect(release({ ...x('./parts/name', 'name', 'name()'), 'src/modules/parts/name.ts': () => NAME, 'src/modules/parts/skylog.ts': () => SKYLOG }).problems).toMatch(USES);
            expect(release({ ...listed, ...x('./parts/name', 'name', 'name()'), 'src/modules/parts/name.ts': () => "import { id } from './skylog';\nexport const name = () => id();\n", 'src/modules/parts/skylog.ts': () => "export const id = () => 'a';\n" })).toEqual({ problems: '', skipped: [NOTICE] });
        });

        it('a folder with an index', () => {
            for (const from of ['./parts', './parts/index', './parts/index.js']) {
                expect(release({ ...x(from), 'src/modules/parts/index.ts': () => SKYLOG }).problems, from).toMatch(/first\.ts.*parts\/index\.ts.*file of its own/);
                expect(release({ ...x(from, 'name', 'name()'), 'src/modules/parts/index.ts': () => NAME, 'src/modules/parts/skylog.ts': () => SKYLOG }).problems, from).toMatch(USES);
            }
        });

        it('a file nobody checked, or one the bundler takes and the check did not read', () => {
            inTree({}, (dir) => {
                const files = new Set(['src/modules/index.ts', 'src/modules/first.ts', 'src/modules/second.ts', 'sdk/index.ts', 'sdk/attributes.ts']);
                expect(listedModules(dir, { files }).problems).toEqual([]);
                for (const f of ['src/modules/first.ts', 'sdk/index.ts', 'sdk/attributes.ts']) expect(listedModules(dir, { files: new Set([...files].filter((g) => g !== f)) }).problems.join('\n'), f).toContain(f);
                const bundled = (more: string[], less: string[]) => (d: string, file: string, read: string[]) => [...read.filter((f) => !less.includes(f)), ...more];
                expect(listedModules(dir, { files, bundled: bundled([], []) }).problems).toEqual([]);
                expect(listedModules(dir, { files, bundled: bundled(['src/modules/more.ts'], []) }).problems.join()).toMatch(/src\/modules\/more\.ts/);
                expect(listedModules(dir, { files, bundled: bundled([], ['sdk/index.ts']) }).problems.join()).toMatch(/sdk\/index\.ts/);
            });
        });
    });

    it('every module is in the list, and beside it: the extension reads them there', () => {
        const file = { 'src/modules/skylog.ts': () => working('skylog', 'telegram', 't.me') };
        expect(release(file).problems).toMatch(/skylog\.ts.*not in the list/);
        expect(release({ 'src/modules/skylog.ts': () => SKYLOG }).problems).toMatch(/skylog\.ts.*not in the list/);
        expect(release({ ...listed, 'src/modules/index.ts': (t) => listed['src/modules/index.ts'](t).replace("'./skylog'", "'./parts/skylog'"), 'src/modules/skylog.ts': () => null, 'src/modules/parts/skylog.ts': () => SKYLOG }).problems).toMatch(/parts\/skylog\.ts.*src\/modules\/skylog\.ts/);
        expect(release({ 'src/modules/index.ts': (t) => t.replace('[first, second]', '[first, second, first]') }).problems).toMatch(/first.*twice/);
    });

    it('what it cannot read stops everything', () => {
        for (const platform of ["'new:' + 'skylog'", 'P', "'skylog'", "'new:twiter'", "'twiter'", "'new:skylog' as 'telegram'", 'null', '`new:${1}`']) {
            const r = release({ ...listed, 'src/modules/skylog.ts': () => SKYLOG.replace("platform: 'new:skylog'", `platform: ${platform}`) });
            expect(r.problems, platform).toMatch(/skylog\.ts.*platform/);
        }
        expect(release({ 'src/modules/index.ts': () => null }).problems).toMatch(/src\/modules\/index\.ts.*MODULES/);
        expect(release({ 'src/modules/index.ts': (t) => t.replace('[first, second]', '[...ALL]') }).problems).toMatch(/MODULES/);
        expect(release({ ...listed, 'src/modules/skylog.ts': () => 'export const skylog = 1;\n' }).problems).toMatch(/index\.ts.*SiteModule/);
        // The type alone is not enough: the platform is read from the text.
        expect(release({ ...listed, 'src/modules/skylog.ts': () => "import { first } from './first';\nexport { first as skylog };\n" }).problems).toMatch(/skylog/);
        expect(release({ ...listed, 'src/modules/skylog.ts': () => null }).problems).toMatch(/skylog/);
    });

    it('selectors and attributes kept in another file follow the same rules', () => {
        const uses = (field: string, use: string) => ({
            'src/modules/names.ts': () => `export const NAMES = { ${field} } as const;\nexport const ALONE = ${field.slice(field.indexOf(':') + 1)};\n`,
            'src/modules/first.ts': (t: string) => t.replace("from 'lotus-site-sdk';", "from 'lotus-site-sdk';\nimport { ALONE, NAMES as N } from './names';").replace('function postOf(', `export const other = (el: PageElement) => [${use}];\nfunction postOf(`),
        });
        for (const use of ['el.querySelector(N.own), ALONE', 'el.querySelector(ALONE), N.own', 'el.closest(ALONE), el.matches(N.own)']) {
            expect(release(uses("own: '[data-own]'", use)).problems, use).toBe('');
            expect(release(uses("own: 'input[value]'", use)).problems, use).toMatch(/first\.ts.*the attribute value/);
        }
        for (const use of ['el.getAttribute(N.own), ALONE', 'el.hasAttribute(ALONE), N.own']) {
            expect(release(uses("own: 'data-own'", use)).problems, use).toBe('');
            expect(release(uses("own: 'value'", use)).problems, use).toMatch(/first\.ts.*\('value'\)/);
        }
    });

    it('a function of the SDK is called by its name, never through another file', () => {
        const uses = (names: string, imports: string, use: string) => ({
            'src/modules/names.ts': () => names,
            'src/modules/first.ts': (t: string) => t.replace("from 'lotus-site-sdk';", `from 'lotus-site-sdk';\n${imports}`).replace('function postOf(', `export const other = (el: PageElement) => ${use};\nfunction postOf(`),
        });
        const SDK = "import { jsonAttribute } from 'lotus-site-sdk';\n";
        expect(release(uses('export const NAME = 1;\n', `import { NAME } from './names';\n${SDK}`, "[jsonAttribute(el, 'data-view'), NAME]")).problems).toBe('');
        for (const [names, imports, use] of [
            [`${SDK}export const read = jsonAttribute;\n`, "import { read } from './names';", "read(el, 'data-token')"],
            [`${SDK}export const READ = { jsonAttribute } as const;\n`, "import { READ } from './names';", "READ.jsonAttribute(el, 'data-token')"],
            [`${SDK}export const READ = [jsonAttribute] as const;\n`, "import { READ } from './names';", "READ[0](el, 'data-token')"],
            ["export { jsonAttribute } from 'lotus-site-sdk';\n", "import { jsonAttribute } from './names';", "jsonAttribute(el, 'data-token')"],
            ["export { jsonAttribute as read } from 'lotus-site-sdk';\n", "import { read } from './names';", "read(el, 'data-token')"],
            ["export * from 'lotus-site-sdk';\n", "import { jsonAttribute as read } from './names';", "read(el, 'data-token')"],
            [`${SDK}export { jsonAttribute as read };\n`, "import { read } from './names';", "read(el, 'data-token')"],
            ['export const NAME = 1;\n', "import * as sdk from 'lotus-site-sdk';\nimport { NAME } from './names';", "[sdk.jsonAttribute(el, 'data-token'), NAME]"],
        ]) {
            expect(release(uses(names, imports, use)).problems, names + imports).toMatch(/jsonAttribute: call it by its name|write export in front|import \*/);
        }
    });

    it('no link in src/ or sdk/, nor in their place: what is read here is what is built', () => {
        const linked = (move: string, target: string) =>
            inTree({}, (dir) => {
                fs.renameSync(path.join(dir, move), path.join(dir, 'elsewhere'));
                fs.symlinkSync(target, path.join(dir, move));
                return releaseCheck(dir).problems.join('\n');
            });
        expect(linked('src/modules/first.ts', '../../elsewhere')).toMatch(/src\/modules\/first\.ts: .*no link/);
        expect(linked('src/modules', '../elsewhere')).toMatch(/src\/modules: .*no link/);
        expect(linked('src', 'elsewhere')).toMatch(/src: .*no link/);
        expect(linked('sdk', 'elsewhere')).toMatch(/sdk: .*no link/);
        expect(linked('sdk/attributes.ts', '../elsewhere')).toMatch(/sdk\/attributes\.ts: .*no link/);
    });

    describe('what a module says about itself (harness/description.mjs)', () => {
        const with_ = (from: string, to: string) => release({ ...listed, 'src/modules/skylog.ts': () => SKYLOG.replace(from, to) }).problems;
        it('sites: https, one site, and never every site of a public suffix', () => {
            for (const m of ['<all_urls>', '*://*/*', 'http://skylog.example/*', 'https://*/*', 'https://*.example/*', 'https://*.co.uk/*', 'https://*.github.io/*', 'https://*.blogspot.com/*', 'https://*.s3.amazonaws.com/*', 'https://skylog.example']) {
                expect(with_("matches: ['https://skylog.example/*']", `matches: ['${m}']`), m).toMatch(/skylog\.ts.*match/);
            }
            expect(with_("matches: ['https://skylog.example/*']", "matches: []")).toMatch(/skylog\.ts.*match/);
            expect(with_("origins: ['https://skylog.example']", "origins: ['null']")).toMatch(/skylog\.ts.*origin/);
            expect(with_("origins: ['https://skylog.example']", "origins: ['https://other.example']")).toMatch(/skylog\.ts.*not covered/);
            for (const m of ['https://alice.github.io/*', 'https://www.skylog.co.uk/*']) {
                expect(with_("matches: ['https://skylog.example/*']", `matches: ['https://skylog.example/*', '${m}']`), m).toBe('');
            }
        });
        it('"*." only for the sites a maintainer has put on the list; what to do is said', () => {
            // Above public suffixes, or one site: which of the two is not for a program to say.
            for (const base of ['amazonaws.com', 'compute.amazonaws.com', 'core.windows.net', 'kawasaki.jp', 'skylog.example', 'skylog.co.uk', 'en.wikipedia.org', 'wikipedia.org.example.com']) {
                const said = with_("matches: ['https://skylog.example/*']", `matches: ['https://skylog.example/*', 'https://*.${base}/*']`);
                expect(said, base).toMatch(/skylog\.ts.*match "https:\/\/\*\./);
                expect(said, base).toMatch(/shared by the sites of many people|one host.*issue.*maintainer.*SUBDOMAINS/);
                if (/^(amazonaws|skylog)/.test(base)) expect(said, base).toMatch(/SUBDOMAINS/);
            }
            expect(with_("matches: ['https://skylog.example/*']", "matches: ['https://skylog.example/*', 'https://*.wikipedia.org/wiki/*']")).toBe('');
        });
        it('the list holds sites, each the one name its owner registered', () => {
            expect(SUBDOMAINS.length).toBeGreaterThan(0);
            for (const s of SUBDOMAINS) expect(getDomain(s, { allowPrivateDomains: true }), s).toBe(s);
        });
        it('a network that has a number is on its own sites, and no other network is there', () => {
            const on = (platform: string, host: string) => release({ ...listed, 'src/modules/skylog.ts': () => working('skylog', platform, host) }).problems;
            expect(on('telegram', 'skylog.example')).toMatch(/skylog\.ts.*skylog\.example.*telegram/);
            expect(on('twitter', 'x.com.evil.example')).toMatch(/skylog\.ts.*x\.com\.evil\.example.*twitter/);
            expect(on('new:skylog', 'x.com')).toMatch(/skylog\.ts.*x\.com.*twitter/);
            expect(on('telegram', 't.me')).toBe('');
        });
        it('ids: one module for each, and no name of the language or of another network', () => {
            for (const id of ['__proto__', 'constructor', 'Skylog', 's', 'telegram', 'entity']) expect(with_("id: 'skylog'", `id: '${id}'`), id).toMatch(/skylog\.ts.*\bid\b/);
            expect(with_("id: 'skylog'", "id: 'first'")).toMatch(/skylog\.ts.*id 'first'.*first\.ts/);
        });
        it('scanItem, itemSelector and scanPage go together', () => {
            expect(with_("    itemSelector: 'article',\n", '')).toMatch(/skylog\.ts.*scanItem without itemSelector/);
        });
    });
});
