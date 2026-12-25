// SPDX-License-Identifier: MIT
// Every module, on every saved page of its site (test/fixtures/<id>/):
// it describes itself correctly, only reads the page, follows the rules of
// harness/check.ts, and finds exactly what <page>.expected.json says.
//
// LOTUS_UPDATE_EXPECTED=1 npm test writes the .expected.json files from
// what the modules find now: read the diff before committing it.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Found } from 'lotus-site-sdk';
import { MODULES } from '../src/modules';
import { checkIncremental, checkModule, expectedOf, itemsOf, keyOf, scanPage, type ExpectedItem } from '../harness/check';
import { FIXTURES, expectedFile, fixtureFiles, loadFixture, moduleCovers, readExpected, runPure } from '../harness/fixtures';

const UPDATE = process.env.LOTUS_UPDATE_EXPECTED === '1';

describe('site modules', () => {
    it('have distinct ids', () => {
        const ids = MODULES.map((m) => m.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    for (const mod of MODULES) {
        describe(mod.id, () => {
            it('describes itself correctly', () => {
                expect(checkModule(mod)).toEqual([]);
            });

            it('has saved pages, each with its expected result, and a test file of its own', () => {
                const files = fixtureFiles(mod.id);
                expect(files.length, `no saved page in test/fixtures/${mod.id}/`).toBeGreaterThan(0);
                expect(fs.existsSync(path.resolve(FIXTURES, `../${mod.id}.test.ts`)), `test/${mod.id}.test.ts is missing`).toBe(true);
                if (!UPDATE) for (const f of files) expect(fs.existsSync(expectedFile(f)), `${path.basename(expectedFile(f))} is missing`).toBe(true);
                const some = files.some((f) => {
                    const fx = loadFixture(f);
                    return scanPage(mod, fx.doc, fx.url).length > 0;
                });
                expect(some, 'no saved page where the module finds something').toBe(true);
            });

            for (const file of fixtureFiles(mod.id)) {
                it(`${path.basename(file)}: reads only, follows the rules, finds what is expected`, () => {
                    const fx = loadFixture(file);
                    expect(moduleCovers(mod, fx.url), `${fx.url.href} is not covered by the module's matches`).toBe(true);

                    const run = runPure(fx.doc, () => scanPage(mod, fx.doc, fx.url));
                    expect(run.used, 'APIs a module must not use').toEqual([]);
                    expect(run.error).toBeUndefined();
                    expect(run.changed, 'the scan changed the page').toBe(0);
                    const found = run.result as Found[];
                    expect(Array.isArray(found)).toBe(true);
                    const { items, problems } = itemsOf(mod, found, fx.doc, fx.url);
                    expect(problems).toEqual([]);

                    const inc = runPure(fx.doc, () => checkIncremental(mod, fx.doc, fx.url, found));
                    expect(inc.used).toEqual([]);
                    expect(inc.error).toBeUndefined();
                    expect(inc.changed).toBe(0);
                    expect(inc.result).toEqual([]);

                    // The same page gives the same items, in the same order.
                    expect(itemsOf(mod, scanPage(mod, fx.doc, fx.url), fx.doc, fx.url).items).toEqual(items);

                    const got = expectedOf(items);
                    if (UPDATE) {
                        fs.writeFileSync(expectedFile(file), JSON.stringify({ found: got }, null, 2) + '\n');
                        return;
                    }
                    const want = readExpected(file);
                    expect(want, `${path.basename(expectedFile(file))} is missing`).not.toBeNull();
                    const bare = (list: ExpectedItem[]) => list.map(({ button, ...item }) => ({ ...item, place: button.place }));
                    expect(bare(got)).toEqual(bare(want!.found));
                    want!.found.forEach((w, i) => {
                        expect(items[i].anchor.matches(w.button.anchor), `${keyOf(items[i])}: anchor is not ${w.button.anchor}`).toBe(true);
                    });
                });
            }
        });
    }
});
