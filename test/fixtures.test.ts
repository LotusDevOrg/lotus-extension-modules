// SPDX-License-Identifier: MIT
// The saved pages hold no more than a module can read (test/fixtures/README.md,
// "Saving a page"): what else a page had can tell who saved it, or about whom.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { STRUCTURE, attributeAllowed, selectorProblem } from '../harness/attributes.mjs';
import { FIXTURES, fixtureFiles, loadFixture } from '../harness/fixtures';

/** Elements that run, load or draw something. */
const NEVER = 'script, style, link, noscript, template, svg, canvas, iframe, object, embed, video, audio, source, picture, base';
/** What stays: the attributes a module reads, those a selector may ask about (harness/attributes.mjs), and two that hold a form together. */
const FORM = ['for', 'name'];
/** The day of every saved page: a real one says when it was saved, or when somebody wrote. */
const DAY = /^2026-01-01(?![0-9])/;

/** What is left to take out of a page: elements, and attributes. */
function tooMuch(doc: Document): { elements: string[]; attributes: string[] } {
    const elements = [...doc.querySelectorAll(NEVER)].map((e) => `<${e.localName}>`);
    const attributes = [...doc.querySelectorAll('*')].flatMap((e) =>
        [...e.attributes].flatMap((a) => {
            const out = `<${e.localName} ${a.name}>`;
            if (e.localName === 'meta') return a.name === 'charset' || e.getAttribute('name') === 'lotus-fixture-url' ? [] : out;
            if (a.name === 'alt') return a.value === '' ? [] : out;
            if (a.name === 'src') return a.value.startsWith('data:,') ? [] : out;
            if (a.name === 'datetime') return DAY.test(a.value) ? [] : `${out}: write 2026-01-01 for the day`;
            return attributeAllowed(a.name) || STRUCTURE.includes(a.name) || FORM.includes(a.name) ? [] : out;
        }),
    );
    return { elements, attributes: [...new Set(attributes)] };
}

const modules = fs.readdirSync(FIXTURES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

describe('saved pages', () => {
    for (const file of modules.flatMap(fixtureFiles)) {
        it(path.relative(FIXTURES, file), () => {
            const { doc } = loadFixture(file);
            expect(tooMuch(doc)).toEqual({ elements: [], attributes: [] });
        });
    }

    const attributes = (html: string) => tooMuch(new DOMParser().parseFromString(html, 'text/html')).attributes;
    it('keep what a selector may ask about', () => {
        expect(attributes('<a href="/a" rel="me" target="_blank"><time datetime="2026-01-01T09:30:00+09:00">1 h</time></a><time datetime="2026-01-01"></time><p itemprop="text" aria-current="page"></p>')).toEqual([]);
        for (const name of STRUCTURE) expect(selectorProblem(`[${name}]`), name).toBeNull();
    });
    it('and nothing of the day, the words or the look of the real page', () => {
        expect(attributes('<time datetime="2025-11-03T10:00:00Z"></time><time datetime="2026-01-011"></time>')).toEqual(['<time datetime>: write 2026-01-01 for the day']);
        expect(attributes('<p title="a" aria-label="b" style="c" onclick="d"></p><img alt="e" src="https://a.example/f.png">')).toEqual(['<p title>', '<p aria-label>', '<p style>', '<p onclick>', '<img alt>', '<img src>']);
    });
});
