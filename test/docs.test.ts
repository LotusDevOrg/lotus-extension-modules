// SPDX-License-Identifier: MIT
// @vitest-environment node
// Every link from one page of this repository to another leads somewhere: the
// file is there, and so is the heading.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const skipped = new Set(['node_modules', 'dist', '.git', 'coverage']);
const pages = fs.readdirSync(ROOT, { withFileTypes: true }).filter((e) => !skipped.has(e.name)).flatMap((e) => (e.isDirectory()
    ? fs.readdirSync(path.join(ROOT, e.name), { recursive: true, encoding: 'utf8' }).map((f) => path.join(e.name, f))
    : [e.name])).filter((f) => f.endsWith('.md'));
const text = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^( *)```[\s\S]*?^\1```/gm, '');
/** The names GitHub gives the headings of a page. */
const headings = (file: string) => [...text(file).matchAll(/^#+ +(.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));

it('the links between the pages', () => {
    expect(pages).toEqual(expect.arrayContaining(['README.md', path.join('docs', 'first-module.md')]));
    const dead = pages.flatMap((page) => [...text(page).matchAll(/\]\((?!https?:|mailto:)([^)#\s]*)(?:#([^)\s]+))?\)/g)].flatMap(([link, to, heading]) => {
        const file = to ? path.join(path.dirname(page), to) : page;
        const there = fs.existsSync(path.join(ROOT, file)) && (!heading || headings(file).includes(heading));
        return there ? [] : [`${page}: ${link.slice(1)}`];
    }));
    expect(dead).toEqual([]);
});
