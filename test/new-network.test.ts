// SPDX-License-Identifier: MIT
// A network that has no number yet (platform: 'new:<id>'): its module is
// written, linted, tested and merged like any other, says nothing of what a
// vote is on, and is left out of the extension until the number is there
// (test/release.test.ts). And a module written for version 1 is refused with
// what to change (doc/MIGRATE-1-TO-2.md, whose examples are checked here).
// Skylog and its addresses are made up.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { RANK_PLATFORMS, SDK_VERSION, type Found, type Page, type SiteModule } from 'lotus-site-sdk';
import { checkIncremental, checkModule, expectedOf, itemsOf, keyOf, scanPage } from '../harness/check';
import { NUMBERED, READABLE, newNetworkNotice, platformProblem } from '../harness/networks.mjs';
import { targetOf } from '../harness/resolve';
import { lintSource } from '../scripts/lint.mjs';

const ROOT = path.resolve(__dirname, '..');
const url = new URL('https://skylog.example/home');
const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const skylog: SiteModule = {
    sdk: SDK_VERSION,
    id: 'skylog',
    label: 'Skylog',
    platform: 'new:skylog',
    origins: ['https://skylog.example'],
    matches: ['https://skylog.example/*'],
    itemSelector: 'article',
    scan: (p: Page): Found[] => p.querySelectorAll('article').flatMap((el) => itemOfArticle(el) ?? []),
    scanItem: (el) => itemOfArticle(el),
};
function itemOfArticle(el: Parameters<NonNullable<SiteModule['scanItem']>>[0]): Found | null {
    const link = el.querySelector('a.date[href]');
    const authorLink = el.querySelector('a.author[href]') ?? undefined;
    const idElement = el.querySelector('[data-entry]') ?? undefined;
    return link && { kind: 'post', link, ...(authorLink && { authorLink }), ...(idElement && { idElement }), anchor: link, place: 'after', container: el };
}
const ARTICLE = '<article><a class="author" href="/yuki">Yuki</a><p data-entry="7001" title="words of the page">Text</p><a class="date" href="/yuki/entry-42.html">1 h</a></article>';

describe('the platform of a network without a number', () => {
    it("is 'new:' and an id: lower case letters, digits and hyphens", () => {
        for (const id of ['skylog', 'my-network', '9gag', 'pokerstars', 'mastodon', 'blog2']) expect(platformProblem(`new:${id}`), id).toBeNull();
        for (const id of ['', 'a', 'Skylog', 'sky_log', 'sky log', 'sky.log', '-skylog', 'skylog-', 'sky--log', 'skýlog', 'skуlog', 'new:skylog', 'a'.repeat(33)]) expect(platformProblem(`new:${id}`), id).toMatch(/a-z, 0-9/);
        for (const x of [undefined, null, 5, ['new:skylog'], { toString: () => 'new:skylog' }]) expect(platformProblem(x as string)).toMatch(/platform/);
    });

    it('is never the id of a network that is there, nor one that looks like it', () => {
        for (const id of NUMBERED) expect(platformProblem(`new:${id}`), id).toContain(`write platform: '${id}'`);
        expect(platformProblem('new:entity')).toContain("write platform: 'entity'");
        expect(platformProblem('new:lotus')).toMatch(/issue/);
        for (const id of ['twltter', 'tw1tter', 'twiter', 'twitterr', 'twittre', 'twitter-2', 'x-twitter', 't-w-i-t-t-e-r', 'x', 'x-com', 'telegrarn', 'te1egram', 'telegram-web', 'n0str', 'p0ker', 'faceb00k', 'y0utube', 'you-tube', 'local-business', 'l0tus', 'ent1ty']) {
            expect(platformProblem(`new:${id}`), id).toMatch(/taken for|write platform/);
        }
    });

    it('without "new:": says how to write it', () => {
        expect(platformProblem('skylog')).toContain("platform: 'new:skylog'");
        expect(platformProblem('twitter')).toBeNull();
        expect(platformProblem('entity')).toBeNull();
        expect(platformProblem('Sky log')).toMatch(/platform/);
    });

    it('a network whose number is reserved is a new one too, and the notice says so', () => {
        for (const id of ['youtube', 'facebook']) {
            expect(platformProblem(`new:${id}`), id).toBeNull();
            expect(platformProblem(id), id).toContain(`platform: 'new:${id}'`);
            expect(newNetworkNotice(`new:${id}`)).toBe(`${id}: a number is reserved for it; votes start once a released node shows them`);
        }
        expect(platformProblem('new:youtu-be')).toContain("'new:youtube'");
        expect(newNetworkNotice('new:skylog')).toBe('skylog: no network number yet');
        for (const p of ['twitter', 'entity', 'skylog', '', undefined]) expect(newNetworkNotice(p as string)).toBeNull();
    });

    it('a network that has a number, and whose links cannot be read here yet: says so', () => {
        const links = { twitter: 'https://x.com/a/status/1', telegram: 'https://t.me/c/1234567890/1', nostr: 'https://njump.me/npub1', poker: 'https://poker.example/1', localbusiness: 'https://lb.example/1' };
        for (const id of NUMBERED) {
            const read = targetOf(id, links[id as keyof typeof links]) !== null;
            expect(READABLE.includes(id), id).toBe(read);
            if (!read) expect(platformProblem(id), id).toMatch(/cannot read the links of this network yet, so a module for it cannot be tested here/);
        }
        expect(checkModule({ ...skylog, platform: 'nostr' }).join()).toMatch(/cannot read the links/);
    });

    it('a known network with a mistake in its name is refused, with and without "new:"', () => {
        for (const p of ['twiter', 'new:twiter', 'Twitter', 'telegramm']) expect(platformProblem(p), p).toMatch(/twitter|telegram|a-z, 0-9/);
        expect(platformProblem('twiter')).toContain("write platform: 'twitter'");
    });

    it('the list of the networks with a number is the one of the SDK', () => {
        expect([...NUMBERED]).toEqual([...RANK_PLATFORMS]);
    });
});

describe('checkModule', () => {
    it('accepts it', () => {
        expect(checkModule(skylog)).toEqual([]);
        expect(checkModule({ ...skylog, platform: 'new:twltter' }).join()).toMatch(/taken for/);
        expect(checkModule({ ...skylog, platform: 'skylog' as 'twitter' }).join()).toContain("'new:skylog'");
    });
    it('says what to read when the module is of version 1', () => {
        const { sdk: _, ...one } = skylog;
        expect(checkModule(one as SiteModule).join()).toMatch(/doc\/MIGRATE-1-TO-2\.md/);
    });
});

describe('what a module of such a network finds', () => {
    const read = (html: string, m = skylog) => {
        const doc = page(html);
        const found = scanPage(m, doc, url);
        return { ...itemsOf(m, found, doc, url), more: checkIncremental(m, doc, url, found) };
    };

    it('has no target, which is not a problem', () => {
        const { items, problems, more } = read(ARTICLE);
        expect([...problems, ...more]).toEqual([]);
        expect(items.map((i) => i.target)).toEqual([null]);
        expect(items.map((i) => i.author)).toEqual([undefined]);
        expect(items.map(keyOf)).toEqual(['https://skylog.example/yuki/entry-42.html']);
    });

    it('is written in the .expected.json as the module points at it: the links, and what the id element holds', () => {
        expect(expectedOf(read(ARTICLE).items)).toEqual([
            {
                kind: 'post',
                link: 'https://skylog.example/yuki/entry-42.html',
                authorLink: 'https://skylog.example/yuki',
                idElement: { 'data-entry': '7001' }, // the ids only, no word of the page
                button: { place: 'after', anchor: 'a' },
            },
        ]);
        expect(expectedOf(read('<article><a class="date" href="https://skylog.example/yuki/entry-43.html">1 h</a></article>').items)).toEqual([
            { kind: 'post', link: 'https://skylog.example/yuki/entry-43.html', button: { place: 'after', anchor: 'a' } },
        ]);
    });

    it('follows every other rule', () => {
        const bad = (html: string, over: (f: Found) => Found = (f) => f) => read(html, { ...skylog, scan: (p, u) => skylog.scan(p, u).map(over) }).problems.join();
        expect(bad(ARTICLE.replace('/yuki/entry-42.html', 'javascript:alert(1)'))).toMatch(/link/);
        expect(bad(ARTICLE.replace('/yuki/entry-42.html', 'http://skylog.example/yuki/entry-42.html'))).toMatch(/link/);
        expect(bad(ARTICLE.replace('/yuki/entry-42.html', 'https://a@skylog.example/yuki/entry-42.html'))).toMatch(/link/);
        expect(bad(ARTICLE.replace('"/yuki"', '"mailto:yuki@skylog.example"'))).toMatch(/authorLink/);
        expect(bad(ARTICLE, (f) => ({ ...f, authorLink: f.anchor.closest('article')! }))).toMatch(/authorLink/);
        expect(bad(ARTICLE, (f) => ({ ...f, kind: 'entity' }))).toMatch(/kind/);
        expect(bad(ARTICLE, (f) => ({ ...f, target: { platform: 'skylog', profile: 'yuki' } }) as Found)).toMatch(/MIGRATE-1-TO-2/);
        expect(bad(ARTICLE.replace('</article>', ARTICLE.slice(9)))).toBe(''); // one container, one item
    });

    it('a network with a number is still read from the address', () => {
        expect(read('<article><a class="date" href="https://skylog.example/yuki/entry-42.html">1 h</a></article>', { ...skylog, platform: 'twitter' }).problems.join()).toMatch(/not the address of an item/);
    });
});

// ── the lint ────────────────────────────────────────────────────────────
const doc = (name: string) => fs.readFileSync(path.join(ROOT, 'doc', name), 'utf8');
/** The code blocks of doc/MIGRATE-1-TO-2.md: the same module before and after. */
const blocks = () => [...doc('MIGRATE-1-TO-2.md').matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
const lint = (text: string) => lintSource('src/modules/skylog.ts', text).map((p) => p.message);

describe('lint', () => {
    const module = (platform: string, before = '') => `import { SDK_VERSION, type RankPlatform, type SiteModule } from 'lotus-site-sdk';
${before}
export const skylog: SiteModule = { sdk: SDK_VERSION, id: 'skylog', label: 'Skylog', platform: ${platform}, origins: [], matches: ['https://${platform === "'telegram'" ? 't.me' : 'skylog.example'}/*'], scan: () => [] };
export type P = RankPlatform;`;

    it('accepts the new form', () => {
        for (const p of ["'new:skylog'", "'new:youtube'", "'telegram'"]) expect(lint(module(p)), p).toEqual([]);
    });

    it('a file holds one module', () => {
        expect(lint(module("'telegram'") + module("'new:skylog'").split('\n')[2].replace('const skylog', 'const other')).join()).toMatch(/one module/);
    });

    it('says how to write a network without a number', () => {
        for (const p of ["'skylog'", "'skylog' as RankPlatform", "'skylog' as SiteModule['platform']"]) expect(lint(module(p)).join('\n'), p).toContain("platform: 'new:skylog'");
        expect(lint(module("'new:twltter'")).join()).toMatch(/taken for/);
        expect(lint(module("'new:telegram'")).join()).toContain("write platform: 'telegram'");
    });

    it('a platform it cannot read is refused', () => {
        for (const [p, before] of [
            ['P', "const P = 'new:skylog';"],
            ['P.a', "const P = { a: 'new:skylog' } as const;"],
            ["('new:' + 'skylog') as 'new:skylog'", ''],
            ['`new:${1}`', ''],
            ['f()', "const f = () => 'new:skylog' as const;"],
        ]) expect(lint(module(p, before)).join('\n'), p).toMatch(/platform: write it here, between quotes/);
        expect(lint(module("'telegram'").replace("platform: 'telegram'", 'platform').replace('\n\n', "\nconst platform = 'new:skylog';\n")).join()).toMatch(/platform: write it here, between quotes/);
        expect(lint(module("'telegram'").replace("platform: 'telegram'", '...M').replace('\n\n', "\nconst M = { platform: 'new:skylog' } as const;\n")).join()).toMatch(/write the fields of a module out/);
    });

    it('the other fields of a module are written out too: the extension reads them without running the module', () => {
        for (const [from, to, name] of [
            ["id: 'skylog'", 'id: ID', 'id'],
            ["label: 'Skylog'", 'label: ID', 'label'],
            ['origins: []', 'origins: [ID]', 'origins'],
            ["matches: ['https://t.me/*']", 'matches: ALL', 'matches'],
        ]) expect(lint(module("'telegram'", "const ID = 'skylog'; const ALL = ['https://skylog.example/*'] as const;").replace(from, to)).join(), to).toContain(`${name}: write it here,`);
    });

    it('a pull request does not add to RANK_PLATFORMS', () => {
        const sdk = fs.readFileSync(path.join(ROOT, 'sdk/index.ts'), 'utf8');
        const of = (text: string) => lintSource('sdk/index.ts', text).map((p) => p.message);
        expect(of(sdk)).toEqual([]);
        const more = of(sdk.replace("'localbusiness'] as const", "'localbusiness', 'skylog'] as const")).join();
        expect(more).toMatch(/RANK_PLATFORMS/);
        expect(more).toContain("platform: 'new:skylog'");
        expect(of(sdk.replace("'poker', ", '')).join()).toMatch(/RANK_PLATFORMS/);
        expect(of(sdk.replace("['twitter', 'nostr', 'telegram', 'poker', 'localbusiness'] as const", '[...MORE] as const')).join()).toMatch(/RANK_PLATFORMS/);
    });
});

describe('doc/MIGRATE-1-TO-2.md', () => {
    it('the module before: refused, with what to change', () => {
        const [before] = blocks();
        const said = lint(before);
        expect(said[0]).toMatch(/version 1.*doc\/MIGRATE-1-TO-2\.md/);
        // One line for each thing to change, and no other.
        expect(said.length).toBeLessThanOrEqual(4);
        expect(said.join('\n')).toContain("platform: 'new:skylog'");
        expect(said.join('\n')).toMatch(/target.*link/);
    });

    it('a module half changed: each thing that is left is said', () => {
        const [before] = blocks();
        const half = before.replace("    id: 'skylog'", "    sdk: 2,\n    id: 'skylog'");
        expect(half).not.toBe(before);
        expect(lint(half).join('\n')).toMatch(/target.*link.*MIGRATE-1-TO-2/);
        expect(lint(half).join('\n')).toContain("platform: 'new:skylog'");
    });

    it('the module after: accepted', () => {
        expect(lint(blocks()[1])).toEqual([]);
    });

    it('fits on one page', () => {
        expect(doc('MIGRATE-1-TO-2.md').split('\n').length).toBeLessThanOrEqual(130);
    });
});
