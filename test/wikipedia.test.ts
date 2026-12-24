// SPDX-License-Identifier: MIT
// The Wikipedia module (test/fixtures/wikipedia/): the article's entity from
// the page's own Wikidata link, never from a link written in the article.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { wikipedia, isWikipediaOrigin } from '../src/modules/wikipedia';
import { FIXTURES, loadFixture } from '../harness/fixtures';

const load = (name: string) => loadFixture(path.join(FIXTURES, 'wikipedia', name));
const page = (body: string) => new DOMParser().parseFromString(`<html><body>${body}</body></html>`, 'text/html');
const ARTICLE = new URL('https://en.wikipedia.org/wiki/Douglas_Adams');

describe('Wikipedia module', () => {
    it("the article's entity from its own Wikidata link, next to the title", () => {
        const { doc, url } = load('article.html');
        const f = wikipedia.scan(doc, url);
        expect(f).toHaveLength(1);
        expect(f[0].target).toEqual({ platform: 'entity', key: 'wd:Q243' });
        expect(f[0].anchor.id).toBe('firstHeading');
        doc.querySelector('#t-wikibase')!.remove();
        expect(wikipedia.scan(doc, url)).toEqual([]);
        expect(wikipedia.scan(doc, new URL('https://en.wikipedia.org/w/index.php?title=X'))).toEqual([]);
    });

    it('ignores a look-alike link inside the article text', () => {
        const tools = '<li id="t-wikibase"><a href="https://www.wikidata.org/wiki/Special:EntityPage/Q42">Wikidata item</a></li>';
        const planted = '<span id="t-wikibase"><a href="https://www.wikidata.org/wiki/Q666">x</a></span><a class="wbc-editpage" href="https://www.wikidata.org/wiki/Q667">y</a>';
        const h1 = '<h1 id="firstHeading">Douglas Adams</h1>';
        const key = (body: string) => wikipedia.scan(page(body), ARTICLE).map((f) => (f.target as { key: string }).key);
        // The planted link comes first in the document (a skin whose tools follow the content).
        expect(key(`${h1}<div id="bodyContent"><div id="mw-content-text"><div class="mw-parser-output">${planted}</div></div></div><ul>${tools}</ul>`)).toEqual(['wd:Q42']);
        // A page with no item of its own: nothing to vote on, not the planted one.
        expect(key(`${h1}<div id="mw-content-text"><div class="mw-parser-output">${planted}</div></div>`)).toEqual([]);
        expect(key(`${h1}<ul>${tools}</ul>`)).toEqual(['wd:Q42']);
    });

    it('"Edit links" when the page tools have no Wikidata entry; protocol-relative links', () => {
        const h1 = '<h1 id="firstHeading">Douglas Adams</h1>';
        const keys = (body: string) => wikipedia.scan(page(body), ARTICLE).map((f) => (f.target as { key: string }).key);
        expect(keys(`${h1}<a class="wbc-editpage" href="//www.wikidata.org/wiki/Special:EntityPage/Q42#sitelinks-wikipedia">Edit links</a>`)).toEqual(['wd:Q42']);
        expect(keys(`${h1}<li id="t-wikibase"><a href="https://example.org/wiki/Q42">x</a></li>`)).toEqual([]);
        expect(keys(`${h1}<li id="t-wikibase"><a href="https://www.wikidata.org/wiki/P31">x</a></li>`)).toEqual([]);
    });

    it('Wikipedia sites only, articles only', () => {
        const body = '<h1 id="firstHeading">X</h1><li id="t-wikibase"><a href="https://www.wikidata.org/wiki/Q42">x</a></li>';
        expect(wikipedia.scan(page(body), new URL('https://fr.m.wikipedia.org/wiki/X'))).toHaveLength(1);
        expect(wikipedia.scan(page(body), new URL('https://wikipedia.org.example.com/wiki/X'))).toEqual([]);
        expect(wikipedia.scan(page(body), new URL('https://en.wikipedia.org/w/index.php?title=X'))).toEqual([]);
        expect(isWikipediaOrigin('https://en.wikipedia.org')).toBe(true);
        expect(isWikipediaOrigin('https://en.m.wikipedia.org')).toBe(true);
        expect(isWikipediaOrigin('http://en.wikipedia.org')).toBe(false);
        expect(isWikipediaOrigin('https://en.wikipedia.org.example.com')).toBe(false);
    });
});
