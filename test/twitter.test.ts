// SPDX-License-Identifier: MIT
// The X module on saved X pages (test/fixtures/twitter/).
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import type { RankTargetRef } from 'lotus-site-sdk';
import { postOf, profileOfUrl, twitter } from '../src/modules/twitter';
import { FIXTURES, loadFixture } from '../harness/fixtures';

const load = (name: string) => loadFixture(path.join(FIXTURES, 'twitter', name));
const ref = (t: unknown) => t as RankTargetRef;

describe('X module on saved pages', () => {
    it('signed-out profile: no button (signed out, X gets buttons only on a post\'s own page)', () => {
        const { doc, url } = load('signed-out-profile.html');
        expect(twitter.scan(doc, url)).toEqual([]);
    });
    it('signed-out post page: one post, no profile', () => {
        const { doc, url } = load('signed-out-post.html');
        const found = twitter.scan(doc, url);
        expect(found.map((f) => [f.kind, ref(f.target).profile, ref(f.target).post])).toEqual([['post', 'example_user', '1870000000000000005']]);
    });

    it('login and missing profile pages: nothing', () => {
        for (const f of ['signed-out-login.html', 'signed-out-missing-profile.html']) {
            const { doc, url } = load(f);
            expect(twitter.scan(doc, url)).toEqual([]);
        }
    });

    it('signed-in timeline: own ids, repost author, quoted post left out, fallback anchor', () => {
        const { doc, url } = load('signed-in-timeline.html');
        const found = twitter.scan(doc, url);
        expect(found.map((f) => `${ref(f.target).profile}/${ref(f.target).post}`)).toEqual([
            'example_lotus/1860000000000000001',
            'example_carol/1860000000000000002',
            'example_dave/1860000000000000003',
            'example_frank/1860000000000000004',
        ]);
        // The button goes in the post's own actions bar, not the quoted one's.
        const dave = found[2];
        expect(dave.anchor.getAttribute('role')).toBe('group');
        expect(dave.anchor.closest('div[role="link"]')).toBeNull();
        // No actions bar: next to the date link.
        expect(found[3].place).toBe('after');
    });

    it('signed-in profile page: profile next to the name', () => {
        const { doc, url } = load('signed-in-profile.html');
        const prof = twitter.scan(doc, url).filter((f) => f.kind === 'profile');
        expect(prof).toHaveLength(1);
        expect(prof[0].target).toEqual({ platform: 'twitter', profile: 'example_lotus' });
        expect(prof[0].anchor.getAttribute('data-testid')).toBe('UserName');
    });

    it('an article inside an article is not a post of its own', () => {
        const doc = new DOMParser().parseFromString(
            '<article><div data-testid="User-Name"><a href="/outer">O</a><a href="/outer/status/11"><time>1</time></a></div>' +
                '<article><div data-testid="User-Name"><a href="/inner">I</a><a href="/inner/status/22"><time>2</time></a></div></article></article>',
            'text/html',
        );
        const [outer, inner] = [...doc.querySelectorAll('article')];
        expect(postOf(inner)).toBeNull();
        expect(postOf(outer)?.target).toEqual({ platform: 'twitter', profile: 'outer', post: '11' });
        expect(twitter.scan(doc, new URL('https://x.com/home')).map((f) => (f.target as RankTargetRef).profile)).toEqual(['outer']);
    });

    it('profile addresses', () => {
        expect(profileOfUrl(new URL('https://x.com/Example_Alice/with_replies'))).toBe('example_alice');
        expect(profileOfUrl(new URL('https://x.com/home'))).toBeNull();
        expect(profileOfUrl(new URL('https://x.com/i/flow/login'))).toBeNull();
        expect(profileOfUrl(new URL('https://x.com/a/status/1'))).toBeNull();
        expect(profileOfUrl(new URL('https://x.com/waytoolonghandle_x'))).toBeNull();
    });
});

describe('the button is for the post shown, or there is none', () => {
    const keys = (name: string) => {
        const { doc, url } = load(name);
        return twitter.scan(doc, url).map((f) => `${f.kind}:${ref(f.target).profile}/${ref(f.target).post ?? ''}`);
    };
    const one = (html: string, url = 'https://x.com/home') => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return twitter.scan(doc, new URL(url)).filter((f) => f.kind === 'post').map((f) => `${ref(f.target).profile}/${ref(f.target).post}`);
    };

    it('signed in: never a quoted post, a link in the text, a nested article or another site', () => {
        expect(keys('spoof-signed-in.html')).toEqual([
            'post:example_grace/1860000000000000011',
            'post:example_henry/1860000000000000018',
            'post:example_leo/1860000000000000017',
            'post:example_mike/1860000000000000019',
        ]);
    });

    it('signed out, lists of posts (profiles, searches): no button on any post, hostile or not', () => {
        // Hand-made pages: no saved x.com page has their cases.
        for (const f of ['spoof-signed-out.html', 'signed-out-context.html', 'signed-out-quote-no-date.html', 'signed-out-rows.html', 'signed-out-residual.html']) {
            expect(keys(f), f).toEqual([]);
        }
    });
    it("a post's page: the main post is the address's post, and no other post takes its id", () => {
        expect(keys('status-page-mismatch.html')).toEqual(['post:example_carol/1860000000000000022']);
        const main = (own: string) =>
            `<article tabindex="-1"><div data-testid="User-Name"><a href="/example_alice"><span>A</span></a><a href="${own}"><time>1</time></a></div></article>`;
        expect(one(main('/example_alice/status/5'), 'https://x.com/Example_Alice/status/5')).toEqual(['example_alice/5']);
        expect(one(main('/example_alice/status/6'), 'https://x.com/Example_Alice/status/5')).toEqual([]);
        // Signed out (no main mark): the post with the address's id must be of the address's handle.
        const so = (handle: string) => `<article><div><a href="/${handle}"><img alt=""></a><a href="/${handle}">${handle}</a></div><a href="/${handle}/status/5">Jan 1</a></article>`;
        expect(one(so('example_alice'), 'https://x.com/example_alice/status/5')).toEqual(['example_alice/5']);
        expect(one(so('example_bob'), 'https://x.com/example_alice/status/5')).toEqual([]);
    });

    it('post links: https on x.com, www.x.com, twitter.com or mobile.twitter.com only', () => {
        const post = (href: string) => one(`<article><div data-testid="User-Name"><a href="/a">A</a><a href="${href}"><time>1</time></a></div></article>`);
        for (const ok of ['/a/status/1', 'https://x.com/a/status/1', 'https://www.x.com/a/status/1', 'https://twitter.com/a/status/1', 'https://mobile.twitter.com/a/status/1?s=20']) {
            expect(post(ok), ok).toEqual(['a/1']);
        }
        for (const bad of [
            'http://x.com/a/status/1',
            'https://evil.example/a/status/1',
            '//evil.example/a/status/1',
            'https://x.com.evil.example/a/status/1',
            'https://mobile.x.com.evil.example/a/status/1',
            'javascript:alert(1)//x.com/a/status/1',
            'data:text/html,/a/status/1',
        ]) {
            expect(post(bad), bad).toEqual([]);
        }
    });

    it('ambiguous: two different posts of their own, no button', () => {
        expect(one('<article><div data-testid="User-Name"><a href="/a">A</a></div><a href="/a/status/1">x</a><a href="/a/status/2">y</a></article>')).toEqual([]);
        // The same post twice (date and views) is not ambiguous.
        expect(one('<article><div data-testid="User-Name"><a href="/a">A</a><a href="/a/status/1"><time>Jan 1</time></a></div><a href="/a/status/1/analytics">10 Views</a></article>')).toEqual(['a/1']);
    });

    it('the button goes in the actions bar of the post itself, never in that of an article inside it', () => {
        const { doc, url } = load('spoof-signed-in.html');
        const mike = twitter.scan(doc, url).find((f) => ref(f.target).profile === 'example_mike')!;
        expect(mike.anchor.getAttribute('role')).toBe('group');
        expect(mike.anchor.hasAttribute('data-lotus-inner')).toBe(false);
        expect(mike.anchor.closest('article')).toBe(mike.container);
    });

    it('a /i/web/status/<id> address is a post page too: its main post must be that post', () => {
        const main = (own: string) =>
            `<article tabindex="-1"><div data-testid="User-Name"><a href="/example_alice"><span>A</span></a><a href="${own}"><time>1</time></a></div></article>`;
        expect(one(main('/example_alice/status/5'), 'https://x.com/i/web/status/5')).toEqual(['example_alice/5']);
        expect(one(main('/example_alice/status/6'), 'https://x.com/i/web/status/5')).toEqual([]);
        expect(one(main('/example_alice/status/6'), 'https://x.com/i/status/5')).toEqual([]);
    });



    it("signed out, on a post's page: the first post must be the address's post", () => {
        const so = (handle: string, id: string) => `<article><div><a href="/${handle}"><img alt=""></a><a href="/${handle}">${handle}</a></div><a href="/${handle}/status/${id}">Jan 1</a></article>`;
        expect(one(so('example_alice', '5'), 'https://x.com/example_alice/status/5')).toEqual(['example_alice/5']);
        expect(one(so('example_alice', '6'), 'https://x.com/example_alice/status/5')).toEqual([]);
        const reply = (handle: string, id: string) => `<article><div><a href="/${handle}"><img alt=""></a><a href="/${handle}">${handle}</a><a href="/${handle}">@${handle}</a><a href="/${handle}/status/${id}">Jan 1</a></div></article>`;
        // Signed out, the replies below the main post get no button.
        expect(one(so('example_alice', '5') + reply('example_bob', '7'), 'https://x.com/example_alice/status/5')).toEqual(['example_alice/5']);
        expect(one(so('example_alice', '5') + so('example_bob', '7'), 'https://x.com/example_alice/status/5')).toEqual(['example_alice/5']);
    });


    it("signed out, a post's page: a button on the main post only, its target the address's", () => {
        // Hand-made: no saved page of x.com has this case.
        expect(keys('status-page-self-reply.html')).toEqual(['post:example_alice/1870000000000000031']);
    });

    it("signed out, /i/status/<id> and /i/web/status/<id>: the post's handle is never one of X's own pages", () => {
        const so = (handle: string) => `<article><div><a href="/${handle}"><img alt=""></a><a href="/${handle}">${handle}</a></div><a href="/${handle}/status/5">Jan 1</a></article>`;
        expect(one(so('example_alice'), 'https://x.com/i/status/5')).toEqual(['example_alice/5']);
        expect(one(so('example_alice'), 'https://x.com/i/web/status/5')).toEqual(['example_alice/5']);
        for (const word of ['i', 'home', 'explore', 'search', 'settings']) {
            expect(one(so(word), 'https://x.com/i/status/5'), word).toEqual([]);
            expect(one(so(word), 'https://x.com/i/web/status/5'), word).toEqual([]);
        }
        // Two posts of its own (the main post and another): none.
        expect(one(`<article><a href="/example_alice/status/5">a</a><a href="/example_bob/status/6">b</a></article>`, 'https://x.com/i/status/5')).toEqual([]);
    });
});

