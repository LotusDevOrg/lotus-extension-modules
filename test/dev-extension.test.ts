// SPDX-License-Identifier: MIT
// The parts of the developer extension: the bytes of a vote, the scores,
// and the item a button stands on at the moment of a click.
import { describe, expect, it, vi } from 'vitest';
import { itemNow, linkFromIds, linkOnPage } from '../dev-extension/item';
import { NETWORKS } from '../dev-extension/networks';
import { PANEL_TAG, Panel } from '../dev-extension/panel';
import { Scores, scoreText, viewOf, type Target } from '../dev-extension/scores';
import { entityId, voteScript } from '../dev-extension/script';
import type { Found, RankPlatform } from 'lotus-site-sdk';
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
        const now = itemNow(twitter, document, url, host, 'twitter/alice/111');
        expect(now.state).toBe('same');
        expect(now.state === 'same' && linkOnPage(now.found, url).href).toBe('https://x.com/alice/status/111');
    });

    it('another post put into the same element: changed, with what is there now', () => {
        const { article, host } = page();
        const links = article.querySelectorAll('a');
        links[0].setAttribute('href', '/bob');
        links[1].setAttribute('href', '/bob/status/222');
        const now = itemNow(twitter, document, url, host, 'twitter/alice/111');
        expect(now.state === 'changed' && now.found.target).toEqual({ platform: 'twitter', profile: 'bob', post: '222' });
    });

    it('nothing there any more, or the button taken out', () => {
        const { article, host } = page();
        article.querySelector('[data-testid="User-Name"]')!.remove();
        expect(itemNow(twitter, document, url, host, 'twitter/alice/111').state).toBe('gone');
        page();
        expect(itemNow(twitter, document, url, document.createElement('span'), 'twitter/alice/111').state).toBe('gone');
    });

    it('no link that holds the id: none is made up', () => {
        const { article } = page();
        const found = twitter.scan(document, url)[0];
        article.querySelectorAll('a').forEach((a) => a.setAttribute('href', '/other'));
        expect(linkOnPage(found, url).href).toBe('');
    });

    describe('its link: never the address of another item', () => {
        /** `html` in one element; the button stands at `[data-at]`, or at the element itself. */
        const of = (t: Target, html: string, address = 'https://example.com/') => {
            document.body.innerHTML = `<article>${html}</article>`;
            const el = document.querySelector('article')!;
            return linkOnPage({ kind: 'post', target: t, anchor: el.querySelector('[data-at]') ?? el, place: 'after', container: el, label: '' } as Found, new URL(address));
        };
        const a = (href: string, at = '') => `<a href="${href}" ${at}>x</a>`;
        const post = (id: string) => target('example', 'example-blog', id);

        it('the one that holds the profile and the post, wherever it stands', () => {
            const right = 'https://example.com/example-blog/entry-555.html';
            for (const html of [a('/other-blog/entry-555.html') + a('/example-blog/entry-555.html'), a('/example-blog/entry-555.html') + a('/other-blog/entry-555.html')]) expect(of(post('555'), html).href, html).toBe(right);
            expect(of(post('42'), a('/other-blog/comments/42?p=2') + a('/example-blog/entry-42.html')).href).toBe('https://example.com/example-blog/entry-42.html');
            expect(of(post('42'), a('https://example-blog.example.com/entry-42.html')).href).toBe('https://example-blog.example.com/entry-42.html');
        });

        it('only links of other items: none is shown, and it is said', () => {
            for (const [id, html] of [['555', a('/other-blog/entry-555.html')], ['42', a('/other-blog/comments/42?p=2')], ['42', a('/example-blog/entry-421.html') + a('/example-blog')]] as const) {
                const link = of(post(id), html);
                expect(link.href, html).toBe('');
                expect(link.note).toMatch(/^none shown: no link of this item holds both/);
            }
            // A name can be any word of an address: only a whole part of it counts.
            expect(of(target('example', 'entry', '555'), a('/other-blog/entry-555.html')).href).toBe('');
            expect(of(target('example', 'entry', '555'), a('/@entry/entry-555.html')).href).toBe('https://example.com/@entry/entry-555.html');
        });

        it('two that hold both ids: none is shown, and both are named', () => {
            const link = of(post('42'), a('/example-blog/entry-42.html') + a('/example-blog/comments/42?p=2'));
            expect(link.href).toBe('');
            expect(link.note).toMatch(/^none shown: 2 links .*entry-42\.html .*comments\/42\?p=2/);
        });

        it('two that hold both: the one the button stands at, or the one the others go on from', () => {
            expect(of(post('42'), a('/example-blog/comments/42') + a('/example-blog/entry-42.html', 'data-at')).href).toBe('https://example.com/example-blog/entry-42.html');
            expect(of(target('twitter', 'alice', '111'), a('/alice/status/111/photo/1') + a('/alice/status/111') + a('/alice/status/111/analytics')).href).toBe('https://example.com/alice/status/111');
        });

        it('the link the button stands at holds the post only: shown, and said', () => {
            const link = of(target('telegram', '-1001234567890', '41'), a('https://t.me/example_channel/41', 'data-at'));
            expect(link.href).toBe('https://t.me/example_channel/41');
            expect(link.note).toMatch(/does not hold the profile/);
            // One that holds both comes first, wherever the button stands.
            expect(of(post('555'), a('/other-blog/entry-555.html', 'data-at') + a('/example-blog/entry-555.html')).href).toBe('https://example.com/example-blog/entry-555.html');
        });

        it('the address of the page, when no link holds both and it does', () => {
            expect(of(post('42'), a('/other-blog/entry-42.html'), 'https://example.com/example-blog/entry-42.html').href).toBe('https://example.com/example-blog/entry-42.html');
            expect(of(post('42'), '', 'https://example.com/other-blog/entry-42.html').href).toBe('');
        });

        it('a profile: not the address of one of its posts', () => {
            const profile = target('example', 'example-blog');
            expect(of(profile, a('/example-blog/entry-7.html')).href).toBe('');
            expect(of(profile, a('/example-blog/entry-7.html') + a('/example-blog/')).href).toBe('https://example.com/example-blog/');
        });

        it('a number is held whole, in an https address only', () => {
            for (const other of ['/example-blog/entry-1234.html', '/example-blog/entry-9123.html', '/example-blog/a123', 'http://example.com/example-blog/123', 'javascript:x']) expect(of(post('123'), a(other)).href, other).toBe('');
        });
    });

    it('the address the ids give', () => {
        expect(linkFromIds(target('twitter', 'jack', '20'))).toBe('https://x.com/jack/status/20');
        expect(linkFromIds(target('telegram', '-1001005640892', '442'))).toBe('https://t.me/c/1005640892/442');
        expect(linkFromIds(target('telegram', 'telegram', '442'))).toBe('');
        expect(linkFromIds(target('example', 'someone', '7'))).toBe('');
        expect(linkFromIds({ platform: 'entity', key: 'wd:Q243' })).toBe('https://www.wikidata.org/wiki/Q243');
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
