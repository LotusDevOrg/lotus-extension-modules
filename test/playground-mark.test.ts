// SPDX-License-Identifier: MIT
// What the playground draws on a saved page, for the one who reviews it.
import { describe, expect, it } from 'vitest';
import type { SiteModule } from 'lotus-site-sdk';
import { itemOf } from '../harness/check';
import { viewOf } from '../harness/page-view';
import { mark } from '../playground/mark';

describe('the mark of an item', () => {
    it("outlines the container, and apart from it the item's own link and its author's", () => {
        const doc = new DOMParser().parseFromString('<article><a id="who" href="https://x.com/alice"></a><p><a id="text" href="https://x.com/bob/status/2"></a></p><a id="own" href="https://x.com/alice/status/1"></a><div id="bar"></div></article>', 'text/html');
        const at = (sel: string) => doc.querySelector<HTMLElement>(sel)!;
        const box = at('article');
        const m = { id: 'twitter', platform: 'twitter', matches: ['https://x.com/*'] } as unknown as SiteModule;
        const { item, problems } = itemOf(m, { kind: 'post', link: viewOf(at('#own')), authorLink: viewOf(at('#who')), anchor: viewOf(at('#bar')), place: 'append', container: viewOf(box) }, doc, new URL('https://x.com/home'));
        expect(problems).toEqual([]);
        const button = mark(doc, item!, 3);
        expect(button.textContent).toContain('3');
        expect(at('#bar').lastElementChild).toBe(button);
        const outline = (sel: string) => at(sel).style.outline;
        for (const sel of ['article', '#own', '#who']) expect(outline(sel), sel).not.toBe('');
        expect(new Set(['article', '#own', '#who'].map(outline)).size).toBe(3);
        expect(outline('#text')).toBe('');
    });
});
