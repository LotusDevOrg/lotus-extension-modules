// SPDX-License-Identifier: MIT
// What a module sees of the page (harness/page-view.ts): elements it can find
// and compare, their addresses and ids, and nothing else.
import { describe, expect, it } from 'vitest';
import { jsonAttribute } from 'lotus-site-sdk';
import { attributeAllowed, selectorProblem } from '../harness/attributes.mjs';
import { ModuleRuleError, elementOf, pageOf, viewOf } from '../harness/page-view';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('the page view', () => {
    const d = parse('<main id="m"><article class="post" data-id="7"><a href="/a/status/1">secret text</a><input value="typed"><b title="words"></b></article></main>');
    const page = pageOf(d);
    const post = page.querySelector('article')!;

    it('finds elements, one object for each', () => {
        const a = post.querySelector('a[href*="/status/"]')!;
        expect(a.getAttribute('href')).toBe('/a/status/1');
        expect(a.closest('article')).toBe(post);
        expect(a.parentElement).toBe(post);
        expect(page.querySelectorAll('a')[0]).toBe(a);
        expect(post.contains(a)).toBe(true);
        expect(a.contains(post)).toBe(false);
        expect(a.contains(null)).toBe(false);
        expect(a.nextElementSibling?.matches('input')).toBe(true);
        expect(a.nextElementSibling?.previousElementSibling).toBe(a);
        expect(a.querySelector('i')).toBeNull();
        expect(pageOf(d)).toBe(page);
        expect(elementOf(a)).toBe(d.querySelector('a'));
        expect(elementOf(d.querySelector('a'))).toBeNull();
        expect(elementOf({})).toBeNull();
    });

    it('has no text, no value, no window and no way back to the element', () => {
        for (const view of [page, post, post.querySelector('input')!, page.querySelectorAll('a')] as object[]) {
            for (const name of ['textContent', 'innerText', 'innerHTML', 'value', 'ownerDocument', 'defaultView', 'dataset', 'title', 'attributes', 'firstChild', 'addEventListener', 'setAttribute', 'append', 'style', 'click']) {
                expect((view as Record<string, unknown>)[name], name).toBeUndefined();
            }
            expect(Object.isFrozen(view)).toBe(true);
            for (const key of Reflect.ownKeys(view)) expect((view as Record<PropertyKey, unknown>)[key], String(key)).not.toBeInstanceOf(Node);
        }
        expect((post as { constructor?: unknown }).constructor).toBeUndefined();
        expect(String(post)).toBe('[object Object]');
        expect(JSON.stringify(post)).toBe('{}');
        expect(() => { (post as { closest: unknown }).closest = () => null; }).toThrow();
        expect(() => { (Object.getPrototypeOf(post) as { closest: unknown }).closest = () => null; }).toThrow();
    });

    it('refuses the attributes and the selectors that tell words or fields', () => {
        const input = post.querySelector('input')!;
        for (const name of ['value', 'title', 'alt', 'aria-label', 'placeholder', 'data-csrf-token', 'data-user-email']) {
            expect(() => input.getAttribute(name), name).toThrow(ModuleRuleError);
            expect(() => input.hasAttribute(name), name).toThrow(ModuleRuleError);
            expect(() => page.querySelector(`[${name}^="t"]`), name).toThrow(ModuleRuleError);
            expect(() => input.matches(`[${name}^="t"]`), name).toThrow(ModuleRuleError);
            expect(() => input.closest(`article [${name}^="t"]`), name).toThrow(ModuleRuleError);
            expect(() => post.querySelectorAll(`[${name}^="t"]`), name).toThrow(ModuleRuleError);
        }
        expect(() => (post.contains as (x: unknown) => boolean)(d.querySelector('a'))).toThrow();
    });

    it('takes texts only: something that turns into another text at each reading is refused', () => {
        const input = post.querySelector('input')!;
        const changing = (first: string, then: string) => { let n = 0; return { toString: () => (n++ ? then : first) } as unknown as string; };
        for (const ask of [
            () => input.getAttribute(changing('href', 'value')),
            () => input.getAttribute(changing('data-id', 'value')),
            () => input.hasAttribute(changing('data-id', 'value')),
            () => page.querySelector(changing('a', '[value^="t"]')),
            () => page.querySelectorAll(changing('a', '[value^="t"]')),
            () => post.querySelector(changing('a', '[value^="t"]')),
            () => post.querySelectorAll(changing('a', '[value^="t"]')),
            () => input.matches(changing('a', '[value^="t"]')),
            () => input.closest(changing('a', '[value^="t"]')),
            () => page.querySelector(['a'] as unknown as string),
            () => input.getAttribute(new String('href') as unknown as string),
            () => page.querySelector(null as unknown as string),
        ]) expect(ask).toThrow(ModuleRuleError);
    });

    it('holds nothing of its own: a copy of a view has no method that could be called with any text', () => {
        for (const view of [page, post]) {
            expect(Reflect.ownKeys(view)).toEqual([]);
            expect({ ...view }).toEqual({});
            expect(Object.values(view)).toEqual([]);
        }
        expect((page as { constructor?: unknown }).constructor).toBeUndefined();
        expect(() => { (page as { querySelector: unknown }).querySelector = () => null; }).toThrow();
        expect(() => { (Object.getPrototypeOf(page) as { querySelector: unknown }).querySelector = () => null; }).toThrow();
        // One page's view does not answer for something else.
        expect(() => (page.querySelector as (this: unknown, s: string) => unknown).call(post, 'a')).toThrow(ModuleRuleError);
        expect(() => (post.querySelector as (this: unknown, s: string) => unknown).call(page, 'a')).toThrow(ModuleRuleError);
    });

    it('a field of the page that hides a member of its form changes nothing', () => {
        const f = parse('<form id="f"><input name="querySelector"><input name="getAttribute"><input name="parentElement"><a href="/x">x</a></form>');
        const form = pageOf(f).querySelector('form')!;
        expect(form.getAttribute('id')).toBe('f');
        expect(form.querySelector('a')?.getAttribute('href')).toBe('/x');
        expect(form.parentElement?.matches('body')).toBe(true);
    });
});

describe('attributes and selectors', () => {
    it('attributes: addresses, ids and structure; no secret, no words', () => {
        for (const ok of ['href', 'id', 'class', 'role', 'rel', 'lang', 'tabindex', 'data-testid', 'data-post', 'data-view']) expect(attributeAllowed(ok), ok).toBe(true);
        for (const no of ['value', 'title', 'src', 'style', 'onclick', 'aria-label', 'data-*', 'data-', 'data-auth-token', 'data-key', 'data-email', 'HREF', 'data-Post', '__proto__', 'constructor']) expect(attributeAllowed(no), no).toBe(false);
    });
    it('selectors: names, ids, classes, those attributes, places in the page', () => {
        for (const ok of [
            'a', '*', '#t-wikibase a[href]', 'a[href*="/status/"]', '[data-testid="User-Name"]', 'div[role=link], article', 'a[href*="[value]"]', "a[href='x:checked']", 'article:not([data-post])', 'li:nth-child(2n+1) > a',
            'time[datetime]', 'a[ href ]', 'a[href="a]b"]', ' a , b ', 'a>b+c~d', ':is(a, .b):not(:empty)', 'article:has(> a[href^="/x"])', 'a:NTH-CHILD( odd )', 'li:nth-last-of-type(-n + 3)', 'a[HREF="x" i]', 'a[lang=fr i]', ':is(p:has(a), b):has(i)',
            '.\u6295\u7a3f, [data-x="\u6295 \u7a3f"]', '[href*="/*"]', '[href*="\'"]', ':scope > a', '.a.b#c[id]:root',
        ]) expect(selectorProblem(ok), ok).toBeNull();
    });
    it('selectors: nothing else', () => {
        for (const [no, why] of [
            ['[value]', 'value'], ['input[ VALUE ^= "a"]', 'value'], ['a[href][title*="x"]', 'title'], [':is([aria-label="x"])', 'aria-label'], ['[*|value="a"]', 'not named'], ['[|value]', 'not named'],
            ['[\\76 alue]', '\\'], ['[href="\\"][value]"]', '\\'], ['[/**/value]', '/*'], ['[value', 'value'], ['[href="a', 'quote'], ['[href', 'bracket'], ['[href=a b]', 'bracket'], ['input:checked', ':checked'], ['input:valid', ':valid'],
            ['input:placeholder-shown', ':placeholder-shown'], ['p:has(:focus)', ':focus'], ['a::before', '::before'], ['[data-token]', 'data-token'], [`a${' '.repeat(1000)}`, '1000'],
            // Chrome takes neither and Firefox takes the first: a module would find its items in one browser only.
            ['[slot~=x s]', 'bracket'], ['a[lang="fr" s]', 'bracket'], ['a:has(b:has(i))', ':has() inside :has()'], ['a:has(> b, :is(p, :not(q:has(i))))', ':has() inside :has()'],
        ]) expect(selectorProblem(no), no).toContain(why);
        for (const no of ['', ' ', ',', 'a,', ',a', 'a,,b', 'a >', '> a', 'a > > b', '()', 'a()', ':is', ':is(', ':is()', ':is(a', ':not(a,)', ':root(a)', ':nth-child', ':nth-child()', ':nth-child(2 of .x)', ':nth-child(x)', 'svg|a', '*|*', '#1', '.1', '.', '#', '-', 'a || b', '&', 'a{}', 'a;b', '@x', '!a', 'a"b"', '[href=1]', '[href=]', '[href==a]', 'a/**/b', '<!--a-->', 'a%']) {
            expect(selectorProblem(no), no).not.toBeNull();
        }
    });
    it('selectors: a text ends where the browser ends it: no control character, no hidden one', () => {
        for (const c of ['\r', '\f', '\n', '\r\n', '\t', '\0', '\x0b', '\x1b', '\x7f', '\x85', '\u2028', '\u2029', '\u00a0', '\u00ad', '\u200b', '\u202e', '\ufeff', '\ud800', '\ue000']) {
            for (const s of [`:is("${c}, [value^=h], ")`, `:is(a[href="${c}], [value^=h], a[href="])`, `:where('${c}, input:checked, ')`, `a[href="${c}"]`, `a${c}b`, `a${c}`]) expect(selectorProblem(s), JSON.stringify(s)).toMatch(/not seen/);
        }
    });
});

describe('jsonAttribute', () => {
    const el = (json: string) => {
        const d = parse('<p></p>');
        d.querySelector('p')!.setAttribute('data-view', json);
        return viewOf(d.querySelector('p')!);
    };
    const read = (json: string) => jsonAttribute(el(json), 'data-view');
    it('reads JSON and base64url JSON, texts and whole numbers', () => {
        const o = { c: -1234567890, p: '42', t: 1700000000, big: 12345678901234567890, half: 0.5, deep: { a: 1 }, none: null, flag: true };
        const want = [['c', '-1234567890'], ['p', '42'], ['t', '1700000000']];
        expect([...read(JSON.stringify(o))!]).toEqual(want);
        expect([...read(btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))!]).toEqual(want);
    });
    it('anything else is null', () => {
        for (const bad of ['', '[1]', '"x"', '12', 'null', '{', 'not base64!', btoa('[1]'), `{"a":"${'x'.repeat(5000)}"}`]) expect(read(bad), bad.slice(0, 20)).toBeNull();
        expect(jsonAttribute(el('{}'), 'data-other')).toBeNull();
        expect(() => jsonAttribute(el('{}'), 'data-token')).toThrow(ModuleRuleError);
        expect([...read('{"__proto__":"x"}')!]).toEqual([['__proto__', 'x']]);
    });
});
