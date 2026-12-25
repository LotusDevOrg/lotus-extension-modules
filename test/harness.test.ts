// SPDX-License-Identifier: MIT
// The harness catches what a module must not do: these modules break the
// rules on purpose, and each break must be seen.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SDK_VERSION, type Found, type SiteModule } from 'lotus-site-sdk';
import { checkIncremental, checkModule, itemOf, itemsOf, keyOf } from '../harness/check';
import { patternMatches, runPure } from '../harness/fixtures';
import { cssEscape } from '../harness/css-escape';
import { entityId, entityKey, entityTarget } from '../harness/entity';
import { elementOf, viewOf } from '../harness/page-view';

/** The link of each is #link, its container <main>, its page https://x.com/home. */
const PLACES = JSON.parse(fs.readFileSync(path.join(__dirname, 'button-places.json'), 'utf8')) as Array<Pick<Found, 'kind' | 'place'> & { what: string; html: string; anchor: string; container?: string; platforms?: string[]; button: boolean }>;

const doc = () => new DOMParser().parseFromString('<main><article id="a"><a href="/u/status/1">t</a><div role="group"></div></article></main>', 'text/html');
const url = new URL('https://example.com/home');

function mod(over: Partial<SiteModule> = {}): SiteModule {
    return { sdk: SDK_VERSION, id: 'example', label: 'Example', platform: 'new:example', origins: ['https://example.com'], matches: ['https://example.com/*'], scan: () => [], ...over };
}

function item(d: Document, over: Partial<Found> = {}): Found {
    const a = d.querySelector('article')!;
    return { kind: 'post', link: viewOf(a.querySelector('a')!), anchor: viewOf(a.querySelector('div')!), place: 'append', container: viewOf(a), ...over };
}

describe('runPure: a module only reads', () => {
    const bad: Array<[string, () => unknown]> = [
        ['fetch', () => fetch('https://example.com/')],
        ['XMLHttpRequest', () => new XMLHttpRequest()],
        ['localStorage', () => localStorage.getItem('x')],
        ['sessionStorage', () => window.sessionStorage.length],
        ['indexedDB', () => indexedDB.open('x')],
        ['setTimeout', () => setTimeout(() => {}, 0)],
        ['cookie', () => document.cookie],
        ['click', () => document.createElement('a').click()],
        ['dispatchEvent', () => document.body.dispatchEvent(new Event('x'))],
        ['open', () => window.open('https://example.com/')],
    ];
    for (const [name, fn] of bad) {
        it(`sees ${name}`, () => {
            const r = runPure(doc(), fn);
            expect(r.used).toContain(name);
            expect(r.error).toBeInstanceOf(Error);
        });
    }

    it('gives everything back afterwards', () => {
        runPure(doc(), () => 1);
        expect(typeof fetch).toBe('function');
        expect(typeof setTimeout).toBe('function');
        expect(typeof localStorage.getItem).toBe('function');
        expect(typeof HTMLElement.prototype.click).toBe('function');
    });

    it('sees a change of the page', () => {
        const d = doc();
        expect(runPure(d, () => d.querySelector('article')!.setAttribute('data-x', '1')).changed).toBeGreaterThan(0);
        expect(runPure(d, () => d.body.append(d.createElement('span'))).changed).toBeGreaterThan(0);
        expect(runPure(d, () => d.querySelectorAll('a').length).changed).toBe(0);
    });
});

describe('checkModule', () => {
    it('a correct module has no problem', () => {
        expect(checkModule(mod())).toEqual([]);
    });
    it('catches wide or plain-http patterns, stray origins and half-incremental modules', () => {
        expect(checkModule(mod({ matches: ['<all_urls>'] })).join()).toMatch(/one site only/);
        expect(checkModule(mod({ matches: ['*://*/*'] })).join()).toMatch(/one site only/);
        expect(checkModule(mod({ matches: ['http://example.com/*'] })).join()).toMatch(/one site only/);
        expect(checkModule(mod({ matches: ['https://*/*'] })).join()).toMatch(/one site only/);
        expect(checkModule(mod({ origins: ['https://other.example.org'] })).join()).toMatch(/not covered/);
        expect(checkModule(mod({ origins: ['https://example.com/path'] })).join()).toMatch(/no path/);
        expect(checkModule(mod({ platform: 'myspace' as never })).join()).toMatch(/has no number yet/);
        expect(checkModule(mod({ sdk: 1 as never })).join()).toMatch(/version 2/);
        expect(checkModule(mod({ id: 'Bad Id' })).join()).toMatch(/id/);
        expect(checkModule(mod({ itemSelector: 'article' })).join()).toMatch(/itemSelector without scanItem/);
        expect(checkModule(mod({ scanItem: () => null })).join()).toMatch(/scanItem without itemSelector/);
    });
    it('the rules of the lint for id, label, origins and matches, when the module runs too', () => {
        for (const matches of [['https://*.co.uk/*'], ['https://*.github.io/*'], ['https://*.com/*'], ['https://*.amazonaws.com/*'], ['https://*.skylog.example/*'], []]) expect(checkModule(mod({ matches, origins: [] })).join(), String(matches)).toMatch(/match/);
        expect(checkModule(mod({ id: 'constructor' })).join()).toMatch(/id/);
        expect(checkModule(mod({ id: 'telegram' })).join()).toMatch(/id/);
        expect(checkModule(mod({ label: '\u0425 (Twitter)' })).join()).toMatch(/label/);
        expect(checkModule(mod({ platform: 'twitter' })).join()).toMatch(/example\.com.*twitter/);
        expect(checkModule(mod({ matches: ['https://example.com/*', 'https://example.com/*'] })).join()).toMatch(/twice/);
    });
    it('a "*." host covers the site and its subdomains only', () => {
        expect(checkModule(mod({ matches: ['https://*.wikipedia.org/*'], origins: ['https://en.wikipedia.org', 'https://wikipedia.org'] }))).toEqual([]);
        expect(checkModule(mod({ matches: ['https://*.wikipedia.org/*'], origins: ['https://badwikipedia.org'] })).join()).toMatch(/not covered/);
    });
    it('a match pattern holds letters, digits and signs only', () => {
        for (const c of ['\u001b[2A\u001b[J', '\u0000', '\u0007', '\u009b2J', '\u202e', '\u200b', '\u00a0', 'é']) {
            const said = checkModule(mod({ matches: ['https://example.com/*', `https://example.com/a${c}b/*`] })).join();
            expect(said, JSON.stringify(c)).toMatch(/match .*%E3/);
            expect(said, JSON.stringify(c)).not.toMatch(/[\p{Cc}\p{Cf}]/u);
        }
        expect(checkModule(mod({ matches: ['https://example.com/*', "https://example.com/%E3%83%96/~a_b-c.html?x=1&y=(2)!$',;:@+*"] }))).toEqual([]);
    });
    it('a label holds no invisible or control character', () => {
        for (const c of ['\u001b[2J', '\u0000', '\n', '\u009b', '\u202e', '\u200b']) expect(checkModule(mod({ label: `Site${c}` })).join(), JSON.stringify(c)).toMatch(/label/);
        expect(checkModule(mod({ label: 'アメーバブログ (Ameba)' }))).toEqual([]);
    });
});

/** An item of a page written by hand: the article of `html`, its first link, the button at its end. */
function itemIn(html: string, over: (d: Document) => Partial<Found> = () => ({}), m = mod({ platform: 'twitter' }), page = url) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    const box = d.querySelector('article')!;
    const f: Found = { kind: 'post', link: viewOf(box.querySelector('a')!), anchor: viewOf(box), place: 'append', container: viewOf(box), ...over(d) };
    const r = itemOf(m, f, d, page);
    return { key: r.item && keyOf(r.item), author: r.item?.author, why: r.problems.join('\n') };
}
const at = (d: Document, sel: string) => viewOf(d.querySelector(sel)!);

describe('itemOf: what the extension takes from what a module points at', () => {
    it('a correct item has no problem, and its target is read from its link', () => {
        expect(itemIn('<article><a href="https://twitter.com/Example_Alice/status/1?s=20">t</a></article>')).toEqual({ key: 'twitter/example_alice/1', author: 'as_written', why: '' });
        // A link that names no site is of the page's own: this page is not X's.
        expect(itemIn('<article><a href="/example_alice/status/1">t</a></article>')).toMatchObject({ key: null, why: expect.stringMatching(/example\.com/) });
    });
    it('a module cannot say what the vote is on, nor what the button says', () => {
        const r = itemIn('<article><a href="https://x.com/example_alice/status/1">t</a></article>', () => ({ target: { platform: 'twitter', profile: 'example_mallory', post: '9' }, label: '@example_bob' }) as never);
        expect(r.key).toBe('twitter/example_alice/1');
        expect(r.why).toMatch(/fields target, label/);
    });
    it('a link that is not one of the site: no button', () => {
        for (const href of ['https://evil.example/example_alice/status/1', 'https://x.com.evil.example/a/status/1', 'http://x.com/a/status/1', 'javascript:alert(1)', 'https://x.com/a/status/abc', 'https://x.com/a/status/18446744073709551616', 'https://x.com/a/status/01', 'https://x.com/home', 'https://x.com/a/b/c', 'https://x.com/%61/status/1', 'https://x.com:443/a/status/1', 'https://u@x.com/a/status/1', '']) {
            const r = itemIn(`<article><a href="${href}">t</a></article>`);
            expect(r.key, href).toBeNull();
            expect(r.why, href).toMatch(/is not the address of an item/);
        }
    });
    it('fields that are not elements of this page, or outside the item: no button', () => {
        const two = '<article><a href="https://x.com/a/status/1">t</a><img></article><p><a id="far" href="https://x.com/b/status/2">x</a></p>';
        const real = (d: Document, sel: string) => d.querySelector(sel) as never;
        expect(itemIn(two, (d) => ({ link: real(d, 'a') })).why).toMatch(/link is not an element/);
        expect(itemIn(two, () => ({ link: { getAttribute: () => 'https://x.com/a/status/1' } as never })).why).toMatch(/link is not an element/);
        expect(itemIn(two, (d) => ({ link: at(d, 'article') })).why).toMatch(/must be an <a href>/);
        expect(itemIn(two, (d) => ({ link: at(d, '#far') })).why).toMatch(/link is not inside container/);
        expect(itemIn(two, (d) => ({ anchor: at(d, '#far') })).why).toMatch(/anchor is not inside container/);
        expect(itemIn(two, () => ({ container: viewOf(doc().querySelector('article')!) })).why).toMatch(/not in the page/);
        expect(itemIn(two, (d) => ({ anchor: at(d, 'a') })).why).toMatch(/inside <a>/);
        expect(itemIn(two, (d) => ({ anchor: at(d, 'img') })).why).toMatch(/inside <img>/);
        expect(itemIn(two, (d) => ({ anchor: at(d, 'a'), place: 'after' })).key).toBe('twitter/a/1');
        expect(itemIn(two, () => ({ place: 'over' as never })).why).toMatch(/place "over"/);
        expect(itemIn(two, () => ({ kind: 'profile' })).why).toMatch(/address of a post/);
    });
    it("an author the site does not check: read from the page only when the author's own link says the same", () => {
        const both = (author: string) => `<article><a href="https://x.com/example_alice/status/1">t</a><i><a href="${author}">who</a></i></article><p><a id="far" href="https://x.com/example_alice">x</a></p>`;
        const withAuthor = (d: Document) => ({ authorLink: at(d, 'i a') });
        expect(itemIn(both('https://x.com/Example_Alice'), withAuthor)).toMatchObject({ key: 'twitter/example_alice/1', author: 'read_from_page' });
        expect(itemIn(both('https://x.com/example_alice'))).toMatchObject({ key: 'twitter/example_alice/1', author: 'as_written' });
        // Two authors: nothing.
        expect(itemIn(both('https://x.com/example_mallory'), withAuthor)).toMatchObject({ key: null, why: expect.stringMatching(/names example_mallory/) });
        // Not a profile's link: a page of the site, another person's post, this post itself.
        for (const href of ['https://x.com/home', 'https://x.com/example_mallory/status/666', 'https://x.com/example_alice/status/1', 'https://elsewhere.example/example_alice']) {
            expect(itemIn(both(href), withAuthor), href).toMatchObject({ key: null, why: expect.stringMatching(/authorLink .* is not the address of a profile of twitter/) });
        }
        expect(itemIn(both('https://x.com/example_alice'), (d) => ({ authorLink: at(d, '#far') }))).toMatchObject({ key: null, why: expect.stringMatching(/authorLink is not inside container/) });
    });
    it("on a network without a number, the link of a post is not its author's", () => {
        const why = (link: string, author: string, kind: Found['kind'] = 'post') => itemIn(`<article><a href="${link}">t</a><i><a href="${author}">who</a></i></article>`, (d) => ({ kind, authorLink: at(d, 'i a') }), mod()).why;
        for (const [link, author] of [
            ['/alice/status/1', '/mallory/status/666'], ['/alice/status/1', '/alice/status/1'], ['/profile/alice.example/post/3kab', '/profile/mallory.example/post/3kzz'], ['/alice/entry-1.html', '/mallory/entry-666.html'],
            ['/p/1', '/p/666'], ['/item?id=1', '/item?id=666'], ['/alice/status/1', 'https://example.com/mallory/status/666?s=20'],
        ]) expect(why(link, author), `${link} ${author}`).toMatch(/authorLink .* is an address like the item's own/);
        for (const [link, author] of [
            ['/alice/status/1', '/alice'], ['/alice/entry-1.html', '/alice/'], ['/p/1', '/u/666'], ['/profile/alice.example/post/3kab', '/profile/alice.example'], ['/en/posts/1', '/en/users/alice'], ['/item?id=1', '/user?id=alice'],
            ['/index.php?topic=1', '/index.php?action=profile&u=1'], ['/alice/a-title', '/authors/alice'], ['/alice/entry-1.html', '/alice/about.html'], ['/en/alice/entry-1', '/en/alice/about'],
        ]) expect(why(link, author), `${link} ${author}`).toBe('');
    });
    it('the same item twice in one container is a problem', () => {
        const d = new DOMParser().parseFromString('<article><a href="https://x.com/a/status/1">t</a><div></div></article>', 'text/html');
        expect(itemsOf(mod({ platform: 'twitter' }), [item(d), item(d)], d, url).problems.join()).toMatch(/twice/);
    });
});

describe('Telegram: the number of the channel comes from the message itself', () => {
    const telegram = mod({ platform: 'telegram' });
    // t.me/s/<channel>: data-view is base64url JSON; `c` is minus the channel's number.
    const view = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const message = (post: string, data: string, link = 'https://t.me/example_channel/42') => `<article data-post="${post}" data-view="${data}"><a href="${link}">t</a></article>`;
    const self = (d: Document) => ({ idElement: at(d, '[data-view]') });
    const read = (html: string, over = self, page = 'https://t.me/s/example_channel') => itemIn(html, over as never, telegram, new URL(page)).key;

    it('data-view c = -1234567890 is the chat -1001234567890', () => {
        expect(read(message('example_channel/42', view({ c: -1234567890, p: 42, t: 1700000000, h: 'x' })))).toBe('telegram/-1001234567890/42');
    });
    it('a link to a comment is no target: it is in another chat, whose number is not in the link', () => {
        for (const link of ['https://t.me/example_channel/42?comment=7', 'https://t.me/example_channel/42?single&comment=7', 'https://t.me/example_channel/42?comment', 'https://t.me/c/1234567890/42?comment=7']) {
            expect(read(message('example_channel/42', view({ c: -1234567890, p: 42 }), link)), link).toBeNull();
        }
        for (const link of ['https://t.me/example_channel/42?single', 'https://t.me/example_channel/42#comment=7', 'https://t.me/c/1234567890/42?thread=7']) {
            expect(read(message('example_channel/42', view({ c: -1234567890, p: 42 }), link)), link).not.toBeNull();
        }
    });
    it('never from another message, not even of the same channel', () => {
        const page = (link: string) => `<article><a href="${link}">t</a></article><div data-post="example_channel/42" data-view="${view({ c: -1234567890, p: 42 })}"></div>`;
        expect(read(page('https://t.me/Example_Channel/43'))).toBeNull();
        expect(read(page('https://t.me/Example_Channel/42'))).toBe('telegram/-1001234567890/42');
        expect(read(page('https://t.me/s/Example_Channel/42?before=50'))).toBe('telegram/-1001234567890/42');
        for (const link of ['https://t.me/s/example_channel/43', 'https://t.me/s/example_channel', 'https://t.me/s/42', 'https://t.me/x/example_channel/42', 'https://t.me/example_channel/42/42']) expect(read(page(link)), link).toBeNull();
    });
    it('only on a page of Telegram: another site can write what it likes there', () => {
        const page = message('example_channel/42', view({ c: -1234567890, p: 42 }));
        expect(read(page)).toBe('telegram/-1001234567890/42');
        for (const other of ['https://other.example', 'https://t.me.other.example', 'https://xn--80adxhks.me', 'http://t.me', 'https://t.me:8443']) expect(read(page, self, `${other}/s/example_channel`), other).toBeNull();
    });
    it('any doubt: no button', () => {
        const good = view({ c: -1234567890, p: 42 });
        expect(read(message('example_channel/42', good), () => ({}) as never), 'no idElement').toBeNull();
        expect(read(message('mallory/42', good)), 'another channel').toBeNull();
        expect(read(message('example_channel/43', good)), 'the data of another message').toBeNull();
        expect(read(message('example_channel/42', view({ c: 1234567890, p: 42 }))), 'a number that is not negative').toBeNull();
        expect(read(message('example_channel/42', view({ c: -1001234567890, p: 42 }))), 'a chat id in place of the number').toBeNull();
        expect(read(message('example_channel/42', view({ c: '-1234567890', p: 42 }))), 'a text').toBeNull();
        expect(read(message('example_channel/42', 'not base64!')), 'not base64').toBeNull();
        expect(read(message('example_channel/42', good, 'https://evil.example/example_channel/42')), 'another site').toBeNull();
    });
    it('a link with the number needs nothing else', () => {
        expect(read(message('', '', 'https://t.me/c/1234567890/42'), () => ({}) as never)).toBe('telegram/-1001234567890/42');
    });
});

describe('a list of items: each with its own place, link and container', () => {
    const news = mod({ platform: 'new:example' });
    /** Three posts of example.com, one inside another (a reply), and a link elsewhere. */
    const PAGE = `<main><article id="a"><p>cats <a id="quoted" href="/bob/2">quoted</a></p><a id="own-a" href="/alice/1">1 h</a><i></i>
        <article id="r"><a id="own-r" href="/carol/3">1 h</a><i></i></article></article>
        <a id="away" href="https://elsewhere.example/x/9"></a><a id="sub" href="https://m.example.com/x/9"></a></main>`;
    const d = new DOMParser().parseFromString(PAGE, 'text/html');
    const f = (link: string, anchor: string, container: string, over: Partial<Found> = {}): Found => ({ kind: 'post', link: at(d, link), anchor: at(d, anchor), place: 'append', container: at(d, container), ...over });
    const problems = (list: Found[], m = news) => itemsOf(m, list, d, url).problems.join('\n');

    it('correct: a reply inside a post is an item of its own', () => {
        expect(problems([f('#own-a', '#a > i', '#a'), f('#own-r', '#r > i', '#r')])).toBe('');
    });
    it('two items on one place', () => {
        expect(problems([f('#own-a', '#a > i', '#a'), f('#quoted', '#a > i', '#a')])).toMatch(/example\.com\/bob\/2: another item has its button at the same place/);
        expect(problems([f('#own-a', '#a > i', '#a'), f('#own-r', '#a > i', '#a', { place: 'after' })])).toMatch(/at the same place/);
    });
    it('two items of one kind in one container: which link is whose cannot be told', () => {
        // Each has the link of the other: every link is in <main>, every button on its own post.
        const swapped = [f('#own-r', '#a > i', 'main'), f('#own-a', '#r > i', 'main')];
        expect(problems(swapped)).toMatch(/^https:\/\/example\.com\/alice\/1: its container also holds https:\/\/example\.com\/carol\/3, another post\..*of its own/);
        const right = [f('#own-a', '#a > i', 'main'), f('#own-r', '#r > i', 'main')];
        expect(problems(right)).toMatch(/of its own/);
        // A profile's header and its first post may share one.
        expect(problems([f('#quoted', '#a > i', '#a', { kind: 'profile' }), f('#own-a', '#a > p', '#a')])).toBe('');
    });
    it('the link, the author or the place of an item that is inside it', () => {
        const reply = f('#own-r', '#r > i', '#r');
        expect(problems([f('#own-r', '#a > i', '#a'), reply])).toMatch(/link is of another item/);
        expect(problems([reply, f('#own-a', '#r > a', '#a', { place: 'after' })])).toMatch(/anchor is of another item/);
        expect(problems([f('#own-a', '#a > i', '#a', { authorLink: at(d, '#own-r') }), reply])).toMatch(/authorLink is of another item/);
    });
    it('a profile points at its name on one of its posts, and its button is outside them', () => {
        const profile = (anchor: string) => problems([f('#own-r', anchor, '#a', { kind: 'profile' }), f('#own-r', '#r > i', '#r')]);
        expect(profile('#a > i')).toBe('');
        expect(profile('#r > a')).toMatch(/inside <a>/);
        expect(problems([f('#own-r', '#r > a', '#a', { kind: 'profile', place: 'after' }), f('#own-r', '#r > i', '#r')])).toMatch(/anchor is of another item/);
    });
    it('a link to another site', () => {
        expect(problems([f('#away', 'main', 'main')])).toMatch(/link .*elsewhere\.example.*matches/);
        expect(problems([f('#sub', 'main', 'main')])).toMatch(/link .*m\.example\.com.*matches/);
        expect(problems([f('#sub', 'main', 'main')], { ...news, matches: ['https://*.example.com/*'] })).toBe('');
        expect(problems([f('#own-a', 'main', 'main', { authorLink: at(d, '#away') })])).toMatch(/authorLink .*elsewhere\.example.*matches/);
    });
});

describe("a button beside another item's link: the vote would be on this one, and seem to be on that one", () => {
    const X = 'https://x.com';
    const OTHER = /beside the link of another item/;
    /** What is said of one item with the link #alice, a button in the place `anchor` and <main> for container; '' when it gets its button. */
    const said = (platform: string, html: string, anchor: string, over: Partial<Found> = {}) => {
        const d = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html');
        const f: Found = { kind: 'post', link: at(d, '#alice'), anchor: at(d, anchor), place: 'append', container: at(d, 'main'), ...over };
        const { items, problems } = itemsOf(mod({ platform: platform as SiteModule['platform'] }), [f], d, url);
        expect(items).toHaveLength(problems.length ? 0 : 1);
        return problems.join('\n');
    };
    const post = (id: string, href: string, more = '') => `<article id="${id}-post"><a id="${id}" href="${href}">1 h</a>${more}<i></i></article>`;

    it('the link of one post, the button in the next one', () => {
        expect(said('twitter', post('alice', `${X}/alice/status/1`) + post('bob', `${X}/bob/status/2`), '#bob-post i')).toMatch(/beside the link of another item, "https:\/\/x\.com\/bob\/status\/2"/);
        for (const [mine, other] of [['/alice/status/1', '/bob/status/2'], ['/alice/entry-1.html', '/bob/entry-2.html'], ['/p/1', '/p/2'], ['/item?id=1', '/item?id=2'], ['/profile/alice.example/post/3kab', '/profile/bob.example/post/3kzz']]) {
            const page = post('alice', mine) + post('bob', other);
            for (const anchor of ['#bob-post i', '#bob-post']) expect(said('new:example', page, anchor), `${mine} ${anchor}`).toMatch(OTHER);
            expect(said('new:example', page, '#bob', { place: 'after' }), mine).toMatch(OTHER);
            expect(said('new:example', `<div>${post('alice', mine)}</div><div>${post('bob', other)}</div>`, '#bob-post i'), mine).toMatch(OTHER);
            expect(said('new:example', page, '#alice-post i'), mine).toBe('');
        }
        // A profile, and the button in somebody else's post; in a post of its own it is in its place.
        const profile = (href: string) => said('twitter', `<h2><a id="alice" href="${X}/alice">a</a></h2>${post('bob', href)}`, '#bob-post i', { kind: 'profile' });
        expect(profile(`${X}/bob/status/2`)).toMatch(OTHER);
        expect(profile(`${X}/alice/status/1`)).toBe('');
    });
    it('where a button may stand: the examples of button-places.json', () => {
        // Each on X, and the posts also on a network without a number, where only the form of the address is known
        // (`platforms`: a form that only X has). `container`: <main> when it is not named.
        const x = { origins: ['https://x.com'], matches: ['https://x.com/*'] };
        expect(PLACES.map((c) => c.button)).toEqual(expect.arrayContaining([true, false]));
        const wrong: string[] = [];
        for (const { what, kind, html, anchor, place, container = 'main', platforms, button } of PLACES) {
            for (const platform of platforms ?? (kind === 'post' ? ['twitter', 'new:example'] : ['twitter'])) {
                const d = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html');
                const r = itemOf(mod({ ...x, platform: platform as SiteModule['platform'] }), { kind, link: at(d, '#link'), anchor: at(d, anchor), place, container: at(d, container) }, d, new URL('https://x.com/home'));
                const why = button ? /^$/ : anchor === container ? /outside the item/ : OTHER;
                if ((r.item !== null) !== button || !why.test(r.problems.join('\n'))) wrong.push(`${platform}: ${what}: ${r.item ? 'a button' : 'no button'}, ${r.problems.join('; ')}`);
            }
        }
        expect(wrong).toEqual([]);
    });
    it('Telegram: another message', () => {
        const view = btoa(JSON.stringify({ c: -1234567890, p: 41 }));
        const page = `<p id="n" data-post="example/41" data-view="${view}"></p>${post('alice', 'https://t.me/example/41')}${post('bob', 'https://t.me/example/42')}${post('carol', 'https://t.me/other/7')}`;
        for (const anchor of ['#bob-post i', '#carol-post i', '#alice-post i']) {
            const d = new DOMParser().parseFromString(page, 'text/html');
            const f: Found = { kind: 'post', link: at(d, '#alice'), anchor: at(d, anchor), place: 'append', container: at(d, 'body'), idElement: at(d, '#n') };
            const r = itemOf(mod({ platform: 'telegram' }), f, d, new URL('https://t.me/s/example'));
            expect(r.item === null, anchor).toBe(anchor !== '#alice-post i');
        }
    });
    it('Telegram: the link of the message itself, and what counts as another one', () => {
        const view = btoa(JSON.stringify({ c: -1234567890, p: 41 }));
        const beside = (href: string) => {
            const d = new DOMParser().parseFromString(`<p id="n" data-post="example/41" data-view="${view}"></p>${post('alice', 'https://t.me/example/41')}<div><a href="${href}">a</a><i id="bar"></i></div>`, 'text/html');
            const f: Found = { kind: 'post', link: at(d, '#alice'), anchor: at(d, '#bar'), place: 'append', container: at(d, 'body'), idElement: at(d, '#n') };
            return itemOf(mod({ platform: 'telegram' }), f, d, new URL('https://t.me/s/example')).item !== null;
        };
        for (const href of ['https://t.me/example/41', 'https://t.me/example/41?single', 'http://t.me/example/41', '/example/41', 'https://t.me/example', 'https://t.me/s/example?before=41', 'https://t.me/s/example', '?before=41', 'tg://resolve?domain=example']) expect(beside(href), href).toBe(true);
        for (const href of ['https://t.me/example/42', 'http://t.me/example/42', 'https://t.me./other/7', '/other/7', 'https://other.t.me/7', 'https://t.me/c/1234567891/41', 'https://t.me/example/41?comment=7', 'https://t.me/other/42/7']) expect(beside(href), href).toBe(false);
    });
    it('beside a quoted post there is none either; next to the date there is', () => {
        const page = '<article><div class="head"><a id="alice" href="/alice/status/1">1 h</a><i></i></div><div class="body"><a href="/bob/status/2">quoted</a><i></i></div></article>';
        expect(said('new:example', page, '.body > i')).toMatch(OTHER);
        expect(said('new:example', page, '.head > i')).toBe('');
        expect(said('new:example', page, '#alice', { place: 'after' })).toBe('');
    });
    it('links that are not of another post: no problem', () => {
        for (const href of ['/alice', '/alice/status/1', '/alice/status/1/likes', '/alice/status/1?s=20', '/alice/about', '/tags/cats', '/u/7', 'https://elsewhere.example/bob/status/2', 'mailto:bob@example.com', '']) {
            expect(said('new:example', `<div><a id="alice" href="/alice/status/1">1 h</a></div><div><a href="${href}">a</a><i></i></div>`, 'div + div > i'), href).toBe('');
        }
        expect(said('new:example', '<div><a id="alice" href="/alice/entry-1.html">1 h</a></div><div><a href="/alice/about.html">a</a><a href="/alice/entry-1.html#comments">2</a><i></i></div>', 'div + div > i')).toBe('');
    });
});

describe('checkIncremental: scanItem + scanPage must find what scan finds', () => {
    const twitter = (over: Partial<SiteModule>) => mod({ platform: 'twitter', itemSelector: 'article', ...over });
    const X = 'https://x.com';
    const d = new DOMParser().parseFromString(`<main>${['a/status/1', 'b/status/2', 'c/status/3'].map((p) => `<article><a href="${X}/${p}">t</a><b></b><i></i></article>`).join('')}</main>`, 'text/html');
    const own = (el: Element, over: Partial<Found> = {}): Found => ({ kind: 'post', link: viewOf(el.querySelector('a')!), anchor: viewOf(el.querySelector('b')!), place: 'append', container: viewOf(el), ...over });
    const all = [...d.querySelectorAll('article')];
    const scan = () => all.map((el) => own(el));
    /** What it says of a module whose scanItem gives `one` for an article. */
    const said = (one: (el: HTMLElement, i: number) => Found | null) => checkIncremental(twitter({ scan, scanItem: (el) => { const i = all.indexOf(elementOf(el) as HTMLElement); return one(all[i], i); } }), d, url, scan()).join('\n');

    it('the same items: no problem', () => {
        expect(said((el) => own(el))).toBe('');
    });
    it('nothing where scan finds something', () => {
        expect(said((el, i) => (i ? own(el) : null))).toMatch(/twitter\/a\/1/);
    });
    it("the neighbour's link, with the button in this article: no button", () => {
        const crossed = (el: Element, i: number) => own(el, { link: viewOf(all[(i + 1) % 3].querySelector('a')!), container: at(d, 'main') });
        const r = itemsOf(twitter({}), all.map(crossed), d, url);
        expect(r.items).toEqual([]);
        expect(r.problems).toHaveLength(3);
        for (const p of r.problems) expect(p).toMatch(/beside the link of another item/);
    });
    it("links exchanged where no button is beside a link: every name is there, every vote is on another post, and it is seen", () => {
        const page = new DOMParser().parseFromString(`<main>${['a/status/1', 'b/status/2', 'c/status/3'].map((p) => `<p><a href="${X}/${p}">t</a></p>`).join('')}${'<article><b></b></article>'.repeat(3)}</main>`, 'text/html');
        const [links, boxes] = [[...page.querySelectorAll('a')], [...page.querySelectorAll('article')]];
        const one = (i: number, link: Element) => own(boxes[i], { link: viewOf(link), container: at(page, 'main') });
        const right = () => boxes.map((_, i) => one(i, links[i]));
        const crossed = () => boxes.map((_, i) => one(i, links[(i + 1) % 3]));
        const names = (found: Found[]) => itemsOf(twitter({}), found, page, url).items.map(keyOf).sort();
        expect(names(crossed())).toEqual(names(right()));
        expect(names(right())).toHaveLength(3);
        const why = checkIncremental(twitter({ scan: right, scanItem: (el) => crossed()[boxes.indexOf(elementOf(el) as HTMLElement)] }), page, url, right()).at(-1);
        for (const k of ['do not find the items that scan finds', 'twitter/a/1', 'twitter/b/2', 'twitter/c/3']) expect(why).toContain(k);
    });
    it('a container outside the element that scanItem was asked about: no button', () => {
        const wide = () => all.slice(0, 1).map((el) => own(el, { container: at(d, 'main') }));
        const m = twitter({ scan: wide, scanItem: (el) => (elementOf(el) === all[0] ? wide()[0] : null) });
        // scan finds the same, and says nothing of where it looked.
        expect(itemsOf(m, wide(), d, url).problems).toEqual([]);
        expect(checkIncremental(m, d, url, wide()).join()).toMatch(/container is not in the element that scanItem was asked about/);
        expect(said((el) => own(el, { container: at(d, 'main') }))).toMatch(/container is not in the element that scanItem was asked about/);
    });
    it('another place, another container', () => {
        expect(said((el) => own(el, { place: 'after' }))).toMatch(/twitter\/a\/1/);
        expect(said((el) => own(el, { anchor: viewOf(el.querySelector('i')!) }))).toMatch(/twitter\/a\/1/);
        expect(said((el) => own(el, { container: at(d, 'main') }))).toMatch(/twitter\/a\/1/);
    });
    it('another kind, on a network where no address says which', () => {
        const page = new DOMParser().parseFromString('<article><a href="/alice/1">t</a><b></b></article>', 'text/html');
        const box = page.querySelector('article')!;
        const m = (kind: 'post' | 'profile') => mod({ itemSelector: 'article', scan: () => [own(box)], scanItem: () => own(box, { kind }) });
        expect(checkIncremental(m('post'), page, url, [own(box)])).toEqual([]);
        expect(checkIncremental(m('profile'), page, url, [own(box)]).join()).toMatch(/profile https:\/\/example\.com\/alice\/1/);
    });
    it('the ids of another element, or none', () => {
        const page = new DOMParser().parseFromString('<article data-post="1"><a href="/alice/1">t</a><b data-post="2"></b></article>', 'text/html');
        const box = page.querySelector('article')!;
        const ids = (el: Element | null) => (el ? { idElement: viewOf(el) } : {});
        const m = (el: Element | null) => mod({ itemSelector: 'article', scan: () => [own(box, ids(box))], scanItem: () => own(box, ids(el)) });
        const why = (el: Element | null) => checkIncremental(m(el), page, url, [own(box, ids(box))]).join();
        expect(why(box)).toBe('');
        expect(why(page.querySelector('b'))).toMatch(/"data-post":"2"/);
        expect(why(null)).toMatch(/"data-post":"1"/);
    });
    it('another author', () => {
        const m = (withAuthor: boolean) => twitter({ scan, scanItem: (el) => own(elementOf(el)!, withAuthor ? { authorLink: viewOf(elementOf(el)!.querySelector('a')!) } : {}) });
        expect(checkIncremental(m(false), d, url, scan())).toEqual([]);
        expect(checkIncremental(m(true), d, url, scan()).join()).toMatch(/twitter\/a\/1/);
    });
    it('a problem of scanItem or scanPage alone is said', () => {
        expect(said((el) => own(el, { link: viewOf(el.querySelector('b')!) }))).toMatch(/must be an <a href>/);
    });
});

describe('what a module says, read once and checked when it runs', () => {
    it('itemSelector follows the rules of selectors, however it was written', () => {
        for (const bad of ['input[value]', 'input:checked', 'a[title', { toString: () => 'article' } as unknown as string]) {
            const m = mod({ itemSelector: bad, scanItem: () => null });
            expect(checkModule(m).join(), String(bad)).toMatch(/itemSelector/);
            expect(checkIncremental(m, doc(), url, []).join(), String(bad)).toMatch(/itemSelector/);
        }
        expect(checkModule(mod({ itemSelector: 'article[data-post]', scanItem: () => null }))).toEqual([]);
    });
    it('a field that changes between two readings counts as it was the first time', () => {
        const d = new DOMParser().parseFromString('<article><a href="https://x.com/a/status/1">t</a><p></p></article><b></b>', 'text/html');
        const box = viewOf(d.querySelector('article')!);
        const reads: Record<string, number> = {};
        const f = new Proxy({ kind: 'post', link: at(d, 'a'), anchor: box, place: 'append', container: box } as Found, {
            get(o, k) {
                reads[String(k)] = (reads[String(k)] ?? 0) + 1;
                return Reflect.get(o, k) as unknown;
            },
        });
        expect(itemOf(mod({ platform: 'twitter' }), f, d, url).item).not.toBeNull();
        expect(Object.entries(reads).filter(([, n]) => n > 1)).toEqual([]);
    });
});

describe('match patterns and CSS.escape', () => {
    it('patternMatches', () => {
        expect(patternMatches('https://x.com/*', new URL('https://x.com/home'))).toBe(true);
        expect(patternMatches('https://x.com/*', new URL('http://x.com/home'))).toBe(false);
        expect(patternMatches('https://*.wikipedia.org/wiki/*', new URL('https://en.wikipedia.org/wiki/X'))).toBe(true);
        expect(patternMatches('https://*.wikipedia.org/wiki/*', new URL('https://en.wikipedia.org/w/index.php'))).toBe(false);
        expect(patternMatches('https://*.wikipedia.org/wiki/*', new URL('https://wikipedia.org.example.com/wiki/X'))).toBe(false);
    });
    it('cssEscape follows CSSOM', () => {
        expect(cssEscape('a"b')).toBe('a\\"b');
        expect(cssEscape('1a')).toBe('\\31 a');
        expect(cssEscape('-')).toBe('\\-');
        expect(cssEscape('-1')).toBe('-\\31 ');
        expect(cssEscape('héllo_w-1')).toBe('héllo_w-1');
    });
});

describe('entities: a website or a Wikidata item (stopgap)', () => {
    it('entityKey', () => {
        for (const [address, key] of [
            ['https://www.wikidata.org/wiki/Q243', 'wd:Q243'], ['https://m.wikidata.org/wiki/Special:EntityPage/Q243#sitelinks', 'wd:Q243'], ['https://wikidata.org/entity/Q243', 'wd:Q243'],
            ['https://www.wikidata.org/wiki/P31', 'dns:wikidata.org'], ['https://www.wikidata.org/wiki/Q0', 'dns:wikidata.org'],
            ['https://www.Example.com/a?b', 'dns:example.com'], ['https://www.com/', 'dns:www.com'], ['https://en.wikipedia.org/wiki/Eiffel_Tower', 'dns:en.wikipedia.org'],
        ]) expect(entityKey(address)?.key, address).toBe(key);
        for (const none of ['http://example.com/', 'https://u@example.com/', 'https://example.com:8443/', 'https://localhost/', 'https://192.0.2.1/', 'https://[::1]/', 'https://exämple.com/', 'ftp://example.com/', '//example.com/', '']) {
            expect(entityKey(none), none).toBeNull();
        }
    });
    it('entityId and entityTarget', () => {
        expect(entityId('wd:Q243')).toBe('35wicsrcclf4w33gvcrhn2k64i');
        expect(entityId('dns:example.com')).toBe('2wdfizeo7qbypvkv6lp25a4p74');
        expect(entityTarget('wd:Q243')).toEqual({ network: 'entity', kind: 'entity', platform: { name: 'entity', byte: 6 }, profile: '35wicsrcclf4w33gvcrhn2k64i', key: 'wd:Q243', claimed: [] });
    });
    it("an entity's link names a Wikidata item, never a whole site; a post's link is never an entity", () => {
        const on = (href: string, platform: SiteModule['platform'], kind: Found['kind']) => itemIn(`<article><a href="${href}">t</a></article>`, () => ({ kind }), mod({ platform })).key;
        expect(on('https://www.wikidata.org/wiki/Special:EntityPage/Q243', 'entity', 'entity')).toBe('entity/wd:Q243');
        expect(on('https://en.wikipedia.org/wiki/Eiffel_Tower', 'entity', 'entity')).toBeNull();
        expect(on('https://example.com/', 'entity', 'entity')).toBeNull();
        expect(on('https://example.com/', 'twitter', 'post')).toBeNull();
        expect(on('https://www.wikidata.org/wiki/Q243', 'twitter', 'post')).toBeNull();
    });
});
