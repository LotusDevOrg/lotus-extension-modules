// SPDX-License-Identifier: MIT
// The X module on saved X pages (test/fixtures/twitter/).
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { postOf, profileOfUrl, twitter } from '../src/modules/twitter';
import { keyOf, readPage } from '../harness/check';
import { FIXTURES, loadFixture } from '../harness/fixtures';
import { elementOf, pageOf, viewOf } from '../harness/page-view';
import { targetOf } from '../harness/resolve';

const load = (name: string) => loadFixture(path.join(FIXTURES, 'twitter', name));
const X = new URL('https://x.com/home');
/** The posts of a page as "<handle>/<number>". */
const posts = (doc: Document, url: URL) => readPage(twitter, doc, url).filter((i) => i.target?.kind === 'post').map((i) => `${i.target?.profile}/${i.target?.post}`);

describe('X module on saved pages', () => {
    it('signed-out profile: no button (signed out, X gets buttons only on a post\'s own page)', () => {
        const { doc, url } = load('signed-out-profile.html');
        expect(readPage(twitter, doc, url)).toEqual([]);
    });
    it('signed-out post page: one post, no profile', () => {
        const { doc, url } = load('signed-out-post.html');
        expect(readPage(twitter, doc, url).map(keyOf)).toEqual(['twitter/example_user/1870000000000000005']);
    });

    it('login and missing profile pages: nothing', () => {
        for (const f of ['signed-out-login.html', 'signed-out-missing-profile.html']) {
            const { doc, url } = load(f);
            expect(readPage(twitter, doc, url)).toEqual([]);
        }
    });

    it('signed-in timeline: own ids, repost author, quoted post left out, fallback anchor', () => {
        const { doc, url } = load('signed-in-timeline.html');
        const found = readPage(twitter, doc, url);
        expect(posts(doc, url)).toEqual([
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

    it('signed out, the date link right in the post: the button goes behind the link, not behind the post', () => {
        const d = new DOMParser().parseFromString('<main><article id="a"><a href="/example_alice">A</a><a id="date" href="/example_alice/status/5">Jan 1</a></article><article id="b"></article></main>', 'text/html');
        const [item] = readPage(twitter, d, new URL('https://x.com/example_alice/status/5'));
        expect([item.anchor.id, item.place, item.container.id]).toEqual(['date', 'after', 'a']);
    });

    it('a profile page without a name to stand at: nothing', () => {
        const at = (inside: string) => readPage(twitter, new DOMParser().parseFromString(`<main><div data-testid="UserDescription"></div>${inside}<a href="/example_alice">Posts</a></main>`, 'text/html'), new URL('https://x.com/example_alice')).map(keyOf);
        expect(at('<h2>Alice</h2>')).toEqual(['twitter/example_alice']);
        expect(at('')).toEqual([]);
    });

    it('signed-in profile page: profile next to the name', () => {
        const { doc, url } = load('signed-in-profile.html');
        const prof = readPage(twitter, doc, url).filter((i) => i.target?.kind === 'profile');
        expect(prof.map(keyOf)).toEqual(['twitter/example_lotus']);
        expect(prof[0].anchor.getAttribute('data-testid')).toBe('UserName');
    });

    it('an article inside an article is not a post of its own', () => {
        const doc = new DOMParser().parseFromString(
            '<article><div data-testid="User-Name"><a href="/outer">O</a><a href="/outer/status/11"><time>1</time></a></div>' +
                '<article><div data-testid="User-Name"><a href="/inner">I</a><a href="/inner/status/22"><time>2</time></a></div></article></article>',
            'text/html',
        );
        const [outer, inner] = [...doc.querySelectorAll('article')];
        expect(postOf(viewOf(inner), pageOf(doc))).toBeNull();
        expect(elementOf(postOf(viewOf(outer), pageOf(doc))?.link)?.getAttribute('href')).toBe('/outer/status/11');
        expect(posts(doc, X)).toEqual(['outer/11']);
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
        return readPage(twitter, doc, url).map((i) => `${i.target?.kind}:${i.target?.profile}/${i.target?.post ?? ''}`);
    };
    const one = (html: string, url = 'https://x.com/home') => {
        return posts(new DOMParser().parseFromString(html, 'text/html'), new URL(url));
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

    it('a status link without a target counts as another post: no button', () => {
        const post = (href: string) =>
            one(`<article><div data-testid="User-Name"><a href="/a">A</a><a href="/a/status/1"><time>1</time></a></div><a href="${href}">x</a><div role="group"></div></article>`);
        const other = [
            '/b/status/2',
            '/i/status/2',
            '/i/web/status/2',
            'https://x.com/i/web/status/2',
            '/a/status/18446744073709551616', // more than 64 bits
            '/a/status/184467440737095516160',
            '/a/status/1/../2',
            '/a/status/1/../../b/status/2',
            '/a/status/',
            'https://x.com./b/status/2', // X's hosts, however they are written
            'https://x.com../b/status/2',
            'https://x.com:8443/b/status/2',
            'https://u@x.com/b/status/2',
            'https://mobile.x.com/b/status/2',
            'https://mobile.twitter.com.:443/b/status/2',
            'http://x.com/b/status/2',
            '//x.com/b/status/2',
            'x.com/b/status/2',
        ];
        expect(other.filter((href) => post(href).length)).toEqual([]);
        // Another site's link is no post of X, and the post's own pages are the post.
        const none = ['https://elsewhere.example/b/status/2', 'https://x.com.elsewhere.example/b/status/2', '/a/status/1?s=20', '/a/status/1/photo/1', '/a/status/1/analytics', 'https://twitter.com/a/status/1/'];
        expect(none.filter((href) => post(href).join() !== 'a/1')).toEqual([]);
    });

    it('the button goes in the actions bar of the post itself, never in that of an article inside it', () => {
        const { doc, url } = load('spoof-signed-in.html');
        const mike = readPage(twitter, doc, url).find((i) => i.target?.profile === 'example_mike')!;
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

    it("X's own pages are nobody's profile", () => {
        // The extension has the same list: a vote on one of these names is refused.
        const PAGES = `404 about account adspolicy api_rules apirules applications apps blog bookmarks communities compose direct_messages download downloads explore faq favorites followers following
            goodies hashtag help home i intent jobs lists login logo logout mentions messages newtwitter notifications oauth personalization places premium privacy pw_rst rules search session sessions settings
            share signup subscription terms tos transparency tvlogin tweetbutton webview welcome who_to_follow`.split(/\s+/);
        expect(PAGES).toHaveLength(57);
        for (const word of PAGES) {
            expect(profileOfUrl(new URL(`https://x.com/${word}`)), word).toBeNull();
            expect(targetOf('twitter', `https://x.com/${word}`), word).toBeNull();
            expect(targetOf('twitter', `https://x.com/${word}/status/1`), word).toBeNull();
        }
        expect(profileOfUrl(new URL('https://x.com/example_lotus'))).toBe('example_lotus');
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

    it("the author is the page's own, or the button says it was not checked", () => {
        const author = (html: string, url = 'https://x.com/home') => readPage(twitter, new DOMParser().parseFromString(html, 'text/html'), new URL(url)).map((i) => i.author);
        // Signed in, the post's header names its author.
        expect(author('<article><div data-testid="User-Name"><a href="/a">A</a><a href="/a/status/1"><time>1</time></a></div></article>')).toEqual(['read_from_page']);
        // Signed out, the author's links are in the post; without one, only the date link says who it is.
        const main = (inside: string) => author(`<article>${inside}<a href="/example_alice/status/5">Jan 1</a></article>`, 'https://x.com/example_alice/status/5');
        expect(main('<a href="/example_alice">Alice</a>')).toEqual(['read_from_page']);
        expect(main('')).toEqual(['as_written']);
        // A link to somebody else (a mention) is not the author's.
        expect(main('<a href="/example_bob">@example_bob</a>')).toEqual(['as_written']);
    });
});
