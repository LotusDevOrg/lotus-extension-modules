// SPDX-License-Identifier: MIT
// The harness catches what a module must not do: these modules break the
// rules on purpose, and each break must be seen.
import { describe, expect, it } from 'vitest';
import type { Found, SiteModule } from 'lotus-site-sdk';
import { checkFound, checkIncremental, checkModule, checkScan, keyOf } from '../harness/check';
import { patternMatches, runPure } from '../harness/fixtures';
import { cssEscape } from '../harness/css-escape';

const doc = () => new DOMParser().parseFromString('<main><article id="a"><a href="/u/status/1">t</a><div role="group"></div></article></main>', 'text/html');
const url = new URL('https://example.com/home');

function mod(over: Partial<SiteModule> = {}): SiteModule {
    return { id: 'example', label: 'Example', platform: 'twitter', origins: ['https://example.com'], matches: ['https://example.com/*'], scan: () => [], ...over };
}

function item(d: Document, over: Partial<Found> = {}): Found {
    const a = d.querySelector('article')!;
    return { kind: 'post', target: { platform: 'twitter', profile: 'u', post: '1' }, anchor: a.querySelector('div')!, place: 'append', container: a, label: '@u · post 1', ...over };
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
        expect(checkModule(mod({ platform: 'My Space' as never })).join()).toMatch(/platform "My Space"/);
        expect(checkModule(mod({ id: 'Bad Id' })).join()).toMatch(/id/);
        expect(checkModule(mod({ itemSelector: 'article' })).join()).toMatch(/itemSelector without scanItem/);
        expect(checkModule(mod({ scanItem: () => null })).join()).toMatch(/scanItem without itemSelector/);
    });
    it('a "*." host covers the site and its subdomains only', () => {
        expect(checkModule(mod({ matches: ['https://*.wikipedia.org/*'], origins: ['https://en.wikipedia.org', 'https://wikipedia.org'] }))).toEqual([]);
        expect(checkModule(mod({ matches: ['https://*.wikipedia.org/*'], origins: ['https://badwikipedia.org'] })).join()).toMatch(/not covered/);
    });
    it('"*." only for the sites listed: *.co.uk would be every site of a country, *.github.io every site of a host', () => {
        for (const host of ['*.co.uk', '*.com.au', '*.github.io', '*.example.com', '*.wikipedia.org.example.com']) {
            expect(checkModule(mod({ matches: ['https://example.com/*', `https://${host}/*`] })).join(), host).toMatch(/SUBDOMAINS_OF/);
        }
    });
    it('a match pattern holds letters, digits and signs only', () => {
        for (const c of ['\u001b[2A\u001b[J', '\u0000', '\u0007', '\u009b2J', '\u202e', '\u200b', '\u00a0', 'é']) {
            const said = checkModule(mod({ matches: ['https://example.com/*', `https://example.com/a${c}b/*`] })).join();
            expect(said, JSON.stringify(c)).toMatch(/match .*%/);
            expect(said).toMatch(/^[ -~]*$/);
            expect(checkModule(mod({ matches: [`http://example.com/${c}`] })).join().split('origin')[0], JSON.stringify(c)).toMatch(/^[ -~]*$/);
        }
        expect(checkModule(mod({ matches: ['https://example.com/*', "https://example.com/%E3%83%96/~a_b-c.html?x=1&y=(2)!$',;:@+*"] }))).toEqual([]);
    });
    it('a label holds no invisible or control character', () => {
        for (const c of ['\u001b[2J', '\u0000', '\n', '\u009b', '\u202e', '\u200b']) expect(checkModule(mod({ label: `Site${c}` })).join(), JSON.stringify(c)).toMatch(/label/);
        expect(checkModule(mod({ label: 'アメーバブログ (Ameba)' }))).toEqual([]);
    });
});

describe('checkFound / checkScan', () => {
    it('a correct item has no problem', () => {
        const d = doc();
        expect(checkFound(mod(), item(d), d)).toEqual([]);
    });
    it('catches wrong targets', () => {
        const d = doc();
        const m = mod();
        expect(checkFound(m, item(d, { target: { platform: 'nostr', profile: 'u', post: '1' } }), d).join()).toMatch(/the module's is "twitter"/);
        expect(checkFound(m, item(d, { target: { platform: 'twitter', profile: 'u', post: 'abc' } }), d).join()).toMatch(/not a number/);
        expect(checkFound(m, item(d, { target: { platform: 'twitter', profile: 'u', post: '18446744073709551616' } }), d).join()).toMatch(/8 bytes/);
        expect(checkFound(m, item(d, { target: { platform: 'twitter', profile: '' } }), d).join()).toMatch(/no profile/);
        expect(checkFound(m, item(d, { target: { platform: 'twitter', profile: 'x'.repeat(65) }, kind: 'profile' }), d).join()).toMatch(/64 bytes/);
        expect(checkFound(m, item(d, { kind: 'profile' }), d).join()).toMatch(/kind "post"/);
        expect(checkFound(m, item(d, { target: { platform: 'twitter', profile: 'u', post: '1', text: 'hi' } as never }), d).join()).toMatch(/only platform, profile, post/);
        expect(checkFound(m, item(d, { kind: 'entity', target: { platform: 'entity', key: 'Q42' } }), d).join()).toMatch(/scheme/);
    });
    it('catches anchors outside the item or the page, and buttons inside links', () => {
        const d = doc();
        const other = doc().querySelector('div')!;
        expect(checkFound(mod(), item(d, { anchor: d.body }), d).join()).toMatch(/not inside container/);
        expect(checkFound(mod(), item(d, { anchor: other, container: other }), d).join()).toMatch(/not in the page/);
        expect(checkFound(mod(), item(d, { anchor: d.querySelector('a')!, place: 'append' }), d).join()).toMatch(/inside <a>/);
        expect(checkFound(mod(), item(d, { anchor: d.querySelector('a')!, place: 'after' }), d)).toEqual([]);
        expect(checkFound(mod(), item(d, { label: '' }), d).join()).toMatch(/empty label/);
    });
    it('the same item twice in one container is a problem', () => {
        const d = doc();
        expect(checkScan(mod(), [item(d), item(d)], d).join()).toMatch(/twice/);
    });
});

describe('checkIncremental', () => {
    it('scanItem + scanPage must find what scan finds', () => {
        const d = doc();
        const f = item(d);
        const good = mod({ itemSelector: 'article', scanItem: () => f, scanPage: () => [] });
        expect(checkIncremental(good, d, url, [f])).toEqual([]);
        const bad = mod({ itemSelector: 'article', scanItem: () => null });
        expect(checkIncremental(bad, d, url, [f]).join()).toMatch(/scan finds \[twitter\/u\/1\]/);
        expect(keyOf(f)).toBe('twitter/u/1');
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
