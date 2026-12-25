// SPDX-License-Identifier: MIT
// @vitest-environment node
// The files GitHub reads (.github). A form or a workflow that is not valid YAML
// is left out by GitHub without a word: here it fails.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';

const DIR = path.resolve(__dirname, '../.github');
const FILES = fs.readdirSync(DIR, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => path.relative(DIR, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
const read = (file: string) => fs.readFileSync(path.join(DIR, file), 'utf8');

/** What a YAML file holds; throws at the first thing that is not strict YAML. */
function yaml(text: string): Record<string, unknown> {
    const doc = parseDocument(text, { strict: true, uniqueKeys: true });
    const wrong = [...doc.errors, ...doc.warnings];
    if (wrong.length) throw new Error(wrong[0].message);
    return doc.toJS() as Record<string, unknown>;
}

describe('.github', () => {
    it('holds nothing but YAML files, the text of a pull request and CODEOWNERS', () => {
        expect(FILES.filter((f) => !/\.yml$/.test(f))).toEqual(['CODEOWNERS', 'pull_request_template.md']);
    });

    for (const file of FILES.filter((f) => /\.yml$/.test(f))) {
        it(`${file} is valid YAML`, () => {
            const held = yaml(read(file));
            if (file.startsWith('workflows/')) expect(Object.keys(held)).toEqual(expect.arrayContaining(['name', 'on', 'jobs']));
            else if (file === 'ISSUE_TEMPLATE/config.yml') expect(held.contact_links).toEqual([expect.objectContaining({ name: expect.any(String), url: expect.stringMatching(/^https:/), about: expect.any(String) })]);
            else {
                // An issue form: https://docs.github.com/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema
                const { name, description, body } = held as { name: unknown; description: unknown; body: Array<{ type: string; id?: string; attributes: Record<string, unknown> }> };
                expect([name, description]).toEqual([expect.any(String), expect.any(String)]);
                for (const b of body) {
                    expect(['markdown', 'textarea', 'input', 'dropdown', 'checkboxes']).toContain(b.type);
                    if (b.type === 'markdown') expect(b.attributes.value).toEqual(expect.any(String));
                    else expect([b.attributes.label, b.attributes.description ?? '']).toEqual([expect.any(String), expect.any(String)]);
                    if (b.type === 'dropdown') expect((b.attributes.options as unknown[]).every((o) => typeof o === 'string')).toBe(true);
                }
                const ids = body.flatMap((b) => b.id ?? []);
                expect(new Set(ids).size).toBe(ids.length);
            }
        });
    }

    it('a text with ": " in it and no quotes is not valid', () => {
        expect(() => yaml('description: Say so too: there is no button there.\n')).toThrow();
        expect(yaml('description: Say so too; there is no button there.\n')).toEqual({ description: 'Say so too; there is no button there.' });
    });

    it('every line of CODEOWNERS names a path and somebody', () => {
        for (const line of read('CODEOWNERS').split('\n').filter((l) => l && !l.startsWith('#'))) expect(line).toMatch(/^\S+( +@[A-Za-z0-9-]+(\/[A-Za-z0-9-]+)?)+$/);
    });
});
