// SPDX-License-Identifier: MIT
// The parts of the developer extension: the bytes of a vote, the scores,
// and the item a button stands on at the moment of a click.
import { describe, expect, it, vi } from 'vitest';
import { buttonModule } from '../dev-extension/adapter';
import { itemNow, linkFromIds } from '../dev-extension/item';
import { NETWORKS } from '../dev-extension/networks';
import { PANEL_TAG, Panel } from '../dev-extension/panel';
import { Scores, scoreText, viewOf, type Target } from '../dev-extension/scores';
import { entityId, voteScript } from '../dev-extension/script';
import { RANK_PLATFORMS, SDK_VERSION, type Found, type PageElement, type RankPlatform, type SiteModule } from 'lotus-site-sdk';
import { twitter } from '../src/modules/twitter';

const target = (platform: string, profile: string, post?: string) => ({ platform: platform as RankPlatform, profile, ...(post === undefined ? {} : { post }) }) as Target;

describe('voteScript', () => {
    // Each of these was read back by a node's dry run (POST social/decode).
    it.each([
        [target('twitter', 'jack', '20'), 'for', '6a0452414e4b510101100000000000000000000000006a61636b080000000000000014'],
        [target('twitter', 'alice_lotus', '1860000000000000001'), 'for', '6a0452414e4b510101100000000000616c6963655f6c6f7475730819d00c25323a0001'],
        [target('telegram', '-1001005640892', '442'), 'against', '6a0452414e4b0001030e2d313030313030353634303839320800000000000001ba'],
        [{ platform: 'entity', key: 'wd:Q243' } as Target, 'for', '6a0452414e4b5101061a3335776963737263636c663477333367766372686e326b363469'],
    ] as const)('%j %s', async (t, direction, hex) => {
        const s = await voteScript(t, direction);
        expect(s.hex).toBe(hex);
        expect(s.parts.map((p) => p.hex).join('')).toBe(hex);
    });

    it('the id of an entity', async () => {
        expect(await entityId('wd:Q243')).toBe('35wicsrcclf4w33gvcrhn2k64i');
        expect(await entityId('wd:Q90')).toBe('awcgivxwvgt2bwvxj3k7g3mjlq');
    });

    it('says why no vote can be written', async () => {
        await expect(voteScript(target('example', 'a'), 'for')).rejects.toThrow(/no number yet/);
        await expect(voteScript(target('telegram', ''), 'for')).rejects.toThrow(/No profile/);
        await expect(voteScript(target('telegram', 'é'.repeat(33)), 'for')).rejects.toThrow(/66 bytes/);
        await expect(voteScript(target('telegram', '1', 'abc'), 'for')).rejects.toThrow(/not a number/);
        await expect(voteScript(target('telegram', '1', '18446744073709551616'), 'for')).rejects.toThrow(/8 bytes/);
        expect((await voteScript(target('telegram', '1', '18446744073709551615'), 'for')).hex).toMatch(/08f{16}$/);
    });

    it('knows the networks the Lotus node has a number for, and no other', () => {
        expect(Object.keys(NETWORKS)).toEqual([...RANK_PLATFORMS]);
        expect(Object.fromEntries(Object.entries(NETWORKS).map(([p, n]) => [p, n.number]))).toEqual({ twitter: 1, nostr: 2, telegram: 3, poker: 4, localbusiness: 5 });
    });
});

describe('Scores', () => {
    const PLATFORMS = { status: 200, body: { platforms: [{ id: 1, name: 'twitter' }, { id: 3, name: 'telegram' }, { id: 6, name: 'entity' }] } };
    const zeros = { ranking: 0, votesPositive: 0, votesNegative: 0 };
    const node = (answers: Record<string, { status: number; body: unknown }>) => {
        const asked: string[] = [];
        const s = new Scores(async (path) => {
            asked.push(path);
            const a = path === 'social/platforms' ? (answers[path] ?? PLATFORMS) : answers[path];
            if (!a) throw new Error('no answer');
            return a;
        });
        return { s, asked };
    };

    it('reads a post, a profile and an entity', async () => {
        const { s } = node({
            'social/twitter/jack/post/20?pageSize=1': { status: 200, body: { summary: { ranking: 5e6, votesPositive: 6, votesNegative: 1 } } },
            'social/telegram/-1001005640892': { status: 200, body: { ranking: -1e6, votesPositive: 0, votesNegative: 1 } },
            'entity/35wicsrcclf4w33gvcrhn2k64i': { status: 200, body: { totals: zeros } },
        });
        expect(await s.score(target('twitter', 'jack', '20'))).toEqual({ state: 'read', up: 6, down: 1, ranking: 5e6 });
        expect(await s.score(target('telegram', '-1001005640892'))).toEqual({ state: 'read', up: 0, down: 1, ranking: -1e6 });
        expect(await s.score({ platform: 'entity', key: 'wd:Q243' })).toEqual({ state: 'read', up: 0, down: 0, ranking: 0 });
    });

    it('a network the node has no name for: said so, never the zeros it answers', async () => {
        const { s, asked } = node({ 'social/example/someone': { status: 200, body: zeros } });
        const t = target('example', 'someone');
        expect(await s.score(t)).toEqual({ state: 'unknown-network' });
        expect(asked).toEqual(['social/platforms']);
        const view = (await s.views([t]))['example/someone'];
        expect(view.listed).toBe(false); // the buttons show "–"
        expect(view.known).toBeUndefined();
    });

    it('the words of a score: never a vote that cannot exist, never zero for what was not read', () => {
        expect(scoreText({ state: 'unknown-network' }, false)).toMatch(/not known by the node yet: it has no number, so there are no votes/);
        expect(scoreText({ state: 'unknown-network' }, true)).toMatch(/not known by the node yet/);
        for (const numbered of [true, false]) expect(scoreText({ state: 'unknown-network' }, numbered)).not.toMatch(/recorded|\b0\b/);
        expect(scoreText({ state: 'read', up: 6, down: 1, ranking: 5e6 }, true)).toBe('6 for, 1 against, score 5 XPI');
        expect(scoreText({ state: 'not-read', why: 'HTTP 503' }, true)).toBe('not read: HTTP 503');
        expect(scoreText(null, true)).toMatch(/^not read/);
    });

    it('no answer, an error or an answer without a score: not read, never zero, and asked again', async () => {
        const t = target('twitter', 'jack');
        expect((await node({}).s.score(t)).state).toBe('not-read');
        expect((await node({ 'social/twitter/jack': { status: 503, body: null } }).s.score(t)).state).toBe('not-read');
        expect((await node({ 'social/twitter/jack': { status: 200, body: {} } }).s.score(t)).state).toBe('not-read');
        const { s, asked } = node({ 'social/platforms': { status: 500, body: null } });
        expect((await s.score(t)).state).toBe('not-read');
        await s.score(t);
        expect(asked).toEqual(['social/platforms', 'social/platforms']);
        expect(viewOf({ state: 'not-read', why: 'x' }, 1).known).toBe(false);
    });

    it('asks once for a score read a moment ago', async () => {
        const { s, asked } = node({ 'social/twitter/jack': { status: 200, body: zeros } });
        await s.score(target('twitter', 'jack'));
        await s.score(target('twitter', 'jack'));
        expect(asked).toEqual(['social/platforms', 'social/twitter/jack']);
    });
});

describe('the item a button stands on', () => {
    const buttons = buttonModule(twitter, document, (text) => { throw new Error(text); });
    const post = (who: string, id: string) =>
        `<div data-testid="User-Name"><a href="/${who}">${who}</a><a href="/${who}/status/${id}"><time>1h</time></a></div><div data-testid="tweetText">text</div><div role="group"></div>`;
    const url = new URL('https://x.com/home');
    const page = () => {
        document.body.innerHTML = `<main><article data-testid="tweet">${post('alice', '111')}</article></main>`;
        const article = document.querySelector('article')!;
        const host = document.createElement('span');
        article.querySelector('[role=group]')!.append(host);
        return { article, host };
    };

    it('the same item', () => {
        const { host } = page();
        const now = itemNow(buttons, document, url, host, 'twitter/alice/111');
        expect(now.state).toBe('same');
        expect(now.state === 'same' && now.found).toMatchObject({ link: 'https://x.com/alice/status/111', author: 'read_from_page', open: false });
    });

    it('another post put into the same element: changed, with what is there now', () => {
        const { article, host } = page();
        const links = article.querySelectorAll('a');
        links[0].setAttribute('href', '/bob');
        links[1].setAttribute('href', '/bob/status/222');
        const now = itemNow(buttons, document, url, host, 'twitter/alice/111');
        expect(now.state === 'changed' && now.found.target).toEqual({ platform: 'twitter', profile: 'bob', post: '222' });
    });

    it('nothing there any more, or the button taken out', () => {
        const { article, host } = page();
        article.querySelector('[data-testid="User-Name"]')!.remove();
        expect(itemNow(buttons, document, url, host, 'twitter/alice/111').state).toBe('gone');
        page();
        expect(itemNow(buttons, document, url, document.createElement('span'), 'twitter/alice/111').state).toBe('gone');
    });

    it('a list without a box around each item: never the neighbour', () => {
        const flat: SiteModule = {
            sdk: SDK_VERSION, id: 'flat', label: 'Flat', platform: 'new:flat', origins: ['https://flat.example'], matches: ['https://flat.example/*'],
            scan: (page) => page.querySelectorAll('main > a[href]').flatMap((link): Found[] => {
                const container = link.closest('main');
                return container ? [{ kind: 'post', link, anchor: link, place: 'after', container }] : [];
            }),
        };
        const at = new URL('https://flat.example/');
        document.body.innerHTML = '<main><a href="/a/1">1</a><i data-lotus-rank="1"></i><a href="/a/2">2</a><i data-lotus-rank="2"></i><a href="/a/3">3</a><i data-lotus-rank="3"></i></main>';
        const mod = buttonModule(flat, document, () => {});
        const [links, hosts] = [document.querySelectorAll('a'), document.querySelectorAll('i')];
        const now = (n: number) => itemNow(mod, document, at, hosts[n - 1], `new:flat/https://flat.example/a/${n}`);
        expect([1, 2, 3].map((n) => now(n).state)).toEqual(['same', 'same', 'same']);
        // The second is no item any more: its button stands between two others.
        links[1].removeAttribute('href');
        expect(now(2)).toEqual({ state: 'gone' });
        expect(now(3).state).toBe('same');
        links[1].setAttribute('href', '/a/9');
        const changed = now(2);
        expect(changed.state === 'changed' && changed.found.link).toBe('https://flat.example/a/9');
    });

    it('the address the ids give', () => {
        expect(linkFromIds(target('twitter', 'jack', '20'))).toBe('https://x.com/jack/status/20');
        expect(linkFromIds(target('telegram', '-1001005640892', '442'))).toBe('https://t.me/c/1005640892/442');
        expect(linkFromIds(target('telegram', 'telegram', '442'))).toBe('');
        expect(linkFromIds(target('example', 'someone', '7'))).toBe('');
        expect(linkFromIds({ platform: 'entity', key: 'wd:Q243' })).toBe('https://www.wikidata.org/wiki/Q243');
    });
});

describe('from a module to the buttons', () => {
    const url = new URL('https://blog.example/home');
    const demo = (platform: SiteModule['platform'], over: Partial<SiteModule> = {}): SiteModule => ({
        sdk: SDK_VERSION, id: 'demo', label: 'Demo', platform, origins: ['https://blog.example'], matches: ['https://blog.example/*'],
        scan: (page) => page.querySelectorAll('article').flatMap((el): Found[] => {
            const link = el.querySelector('a[href]');
            return link ? [{ kind: 'post', link, anchor: link, place: 'after', container: el }] : [];
        }),
        ...over,
    });
    const scan = (mod: SiteModule, html: string) => {
        document.body.innerHTML = html;
        const problems: string[] = [];
        return { found: buttonModule(mod, document, (p) => problems.push(p)).scan(document, url), problems };
    };

    it('a network without a number: the button stands, its link is no target', () => {
        const { found, problems } = scan(demo('new:example'), '<article><a href="/a/7">7</a></article>');
        expect(problems).toEqual([]);
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({ open: true, link: 'https://blog.example/a/7', target: { platform: 'new:example', profile: 'https://blog.example/a/7' } });
        expect(found[0].anchor).toBe(document.querySelector('a'));
        expect(scan(demo('new:example'), '<article><a href="javascript:x">7</a></article>').found).toEqual([]);
    });

    it('a network without a number: the link the module points at, whatever other links the page has', () => {
        const own = demo('new:example', { scan: (page) => page.querySelectorAll('article').flatMap((el): Found[] => {
            const link = el.querySelector('a.own[href]');
            return link ? [{ kind: 'post', link, anchor: link, place: 'after', container: el }] : [];
        }) });
        // (a link to another item, that only names this one's author in its query)
        const other = '<a href="/other-blog/entry-42.html?ref=example-blog">other</a>';
        const plain = scan(own, `<article>${other}<a class="own" href="/example-blog/entry-42.html">own</a></article>`);
        expect(plain.problems).toEqual([]);
        expect(plain.found.map((f) => f.link)).toEqual(['https://blog.example/example-blog/entry-42.html']);
        // An address the extension does not take is said, with the address; the other link never stands in for it.
        const encoded = scan(own, `<article>${other}<a class="own" href="/%E3%83%96/entry-42.html">own</a></article>`);
        expect(encoded.found).toEqual([]);
        expect(encoded.problems.join()).toMatch(/%E3%83%96\/entry-42\.html.*percent sign/);
    });

    it('scanItem: an item of the element it was asked about, or no button', () => {
        document.body.innerHTML = '<main><article><a href="/a/7">7</a></article></main>';
        const own = (container: string) => (el: PageElement): Found => ({ kind: 'post', link: el.querySelector('a')!, anchor: el.querySelector('a')!, place: 'after', container: el.closest(container)! });
        const problems: string[] = [];
        const one = (container: string) => buttonModule(demo('new:example', { itemSelector: 'article', scanItem: own(container) }), document, (p) => problems.push(p)).scanItem!(document.querySelector('article')!, url);
        expect(one('article')).toMatchObject({ link: 'https://blog.example/a/7' });
        expect(problems).toEqual([]);
        expect(one('main')).toBeNull();
        expect(problems).toEqual(['container is not in the element that scanItem was asked about']);
    });

    it('a network with a number: a link that is no item gives no button, and says so', () => {
        const { found, problems } = scan(demo('twitter'), '<article><a href="https://x.com/i/status/7">7</a></article>');
        expect(found).toEqual([]);
        expect(problems[0]).toMatch(/not the address of an item of twitter/);
    });

    it('two posts in one container: told, as the checks do', () => {
        const flat = demo('new:example', { scan: (page) => page.querySelectorAll('main > a[href]').flatMap((link): Found[] => {
            const container = link.closest('main');
            return container ? [{ kind: 'post', link, anchor: link, place: 'after', container }] : [];
        }) });
        const { found, problems } = scan(flat, '<main><a href="/a/1">1</a><a href="/a/2">2</a></main>');
        expect(found).toHaveLength(2);
        expect(problems.join()).toMatch(/\/a\/2: its container also holds .*\/a\/1, another post/);
    });

    it('a broken item and a scan that fails are told, not thrown', () => {
        const outside = scan(demo('new:example', { scan: (page) => [{ kind: 'post', link: page.querySelector('a[href]')!, anchor: page.querySelector('i')!, place: 'after', container: page.querySelector('article')! }] }), '<article><a href="/a/7">7</a></article><i></i>');
        expect(outside).toEqual({ found: [], problems: ['anchor is not inside container'] });
        const text = scan(demo('new:example', { scan: (page) => [...page.querySelectorAll('[title="x"]')].map(() => null as never) }), '');
        expect(text.found).toEqual([]);
        expect(text.problems[0]).toMatch(/^scan failed: the selector/);
    });
});

describe('the panel and the badge', () => {
    const draw = () => {
        const attach = vi.spyOn(Element.prototype, 'attachShadow');
        const panel = new Panel(document);
        const shadow = attach.mock.results[0].value as ShadowRoot;
        attach.mockRestore();
        return { panel, shadow, text: (cls: string) => shadow.querySelector(`.${cls}`)?.textContent ?? null };
    };

    it('always say that votes are simulated', () => {
        const { panel, text } = draw();
        panel.status('Example', 2, []);
        expect(text('badge')).toBe('Lotus developer extension · Example · 2 items with buttons · votes are simulated');
        const update = panel.vote({ direction: 'for', warnings: [], rows: [{ name: 'Score now', value: 'reading…' }] });
        expect(text('panel')).toMatch(/^SIMULATED VOTE: nothing is signed or sent.*reading…$/);
        update({ direction: 'for', warnings: [], rows: [{ name: 'Score now', value: '6 for' }] });
        expect(text('panel')).toMatch(/^SIMULATED VOTE: nothing is signed or sent.*6 for$/);
    });

    it('an answer that comes late does not open a panel again, nor change another one', () => {
        const { panel, shadow, text } = draw();
        const late = { direction: 'for' as const, warnings: [], rows: [{ name: 'Item', value: 'the first' }] };
        const first = panel.vote(late);
        panel.close();
        first(late);
        expect(text('panel')).toBeNull();
        panel.vote({ direction: 'against', warnings: [], rows: [{ name: 'Item', value: 'the second' }] });
        first(late);
        expect(shadow.querySelectorAll('.panel')).toHaveLength(1);
        expect(text('panel')).toContain('the second');
        expect(document.querySelectorAll(PANEL_TAG).length).toBeGreaterThan(0);
    });
});
