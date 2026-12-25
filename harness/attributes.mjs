// SPDX-License-Identifier: MIT
// The attributes of an element a module may read, and those a selector may
// name: the lint (scripts/allowed.mjs), the page view of the tests and the
// playground (harness/page-view.ts), and the extension follow this list.
// Addresses, ids and structure: never the words of the page or a form field.

/** For getAttribute and hasAttribute. `data-*`: any whose name holds none of SECRET. */
export const ATTRIBUTES = ['href', 'id', 'class', 'role', 'rel', 'lang', 'tabindex', 'data-*'];

/** Also for selectors: they say what an element is, not what it says. */
export const STRUCTURE = ['type', 'target', 'datetime', 'dir', 'slot', 'itemprop', 'itemtype', 'itemscope', 'aria-selected', 'aria-current', 'aria-hidden', 'aria-labelledby'];

/** Words of a data-* name that say it holds a secret or a person. */
const SECRET = new Set([
    'token', 'tokens', 'csrf', 'xsrf', 'auth', 'authenticity', 'authorization', 'bearer', 'jwt', 'secret', 'session', 'sid', 'nonce', 'key', 'apikey', 'password', 'passwd', 'pwd',
    'credential', 'credentials', 'cookie', 'signature', 'sig', 'otp', 'code', 'ticket', 'email', 'mail', 'phone', 'viewer', 'me',
]);

export function attributeAllowed(name) {
    if (typeof name !== 'string') return false;
    if (ATTRIBUTES.includes(name) && name !== 'data-*') return true;
    return /^data-[a-z0-9-]+$/.test(name) && !name.slice(5).split('-').some((w) => SECRET.has(w));
}

/** Pseudo-classes about the place of an element. The others tell the state of a field, of the mouse or of the user (:checked, :valid, :placeholder-shown, :focus…). */
const PLACES = new Set([
    'not', 'is', 'where', 'has', 'scope', 'root', 'empty', 'first-child', 'last-child', 'only-child', 'nth-child', 'nth-last-child', 'first-of-type', 'last-of-type', 'only-of-type', 'nth-of-type',
    'nth-last-of-type',
]);

const NAME = /-?[\p{L}_][\p{L}\p{M}\p{N}_-]*/uy;
const QUOTED = /"[^"\\]*"|'[^'\\]*'/uy;
const NTH = / *(?:even|odd|[+-]?\d+|[+-]?\d*n(?: *[+-] *\d+)?) *\)/iuy;

/**
 * What a selector asks that a module may not know, in a few words, or null.
 *
 * It is read from its first character to its last by one small grammar, the
 * part of the browser's that has no two readings: names, #id, .class,
 * [attribute="text"], places (PLACES), lists and combinators, on one line. No
 * escape, no comment, no control character. What does not fit is refused.
 */
export function selectorProblem(selector) {
    if (typeof selector !== 'string') return 'something that is not a text';
    if (selector.length > 1000) return 'more than 1000 characters say';
    // The browser ends a text at \r and \f too, and reads \0 as another character.
    if (!/^[ \p{L}\p{M}\p{N}\p{P}\p{S}]*$/u.test(selector)) return 'something behind a character that is not seen';
    if (selector.includes('\\')) return 'something written with \\';
    let at = 0;
    const take = (form) => {
        form.lastIndex = at;
        const m = form.exec(selector);
        if (m) at = form.lastIndex;
        return m;
    };
    const unread = () => `something that is not read here: ${selector.slice(at, at + 20) || 'its end'}`;

    const attribute = () => {
        const name = take(/ *([a-z0-9-]*)/iuy)[1].toLowerCase();
        if (!name) return `an attribute that is not named: ${selector.slice(at, at + 20)}`;
        if (!attributeAllowed(name) && !STRUCTURE.includes(name)) return `the attribute ${name}`;
        if (take(/ *[~|^$*]?= */uy)) {
            if (!take(QUOTED) && !take(NAME)) return /["']/.test(selector.charAt(at)) ? 'a text whose quote is not closed' : unread();
            take(/ *i(?= *\])/iuy); // (not "s": one browser reads it, the other does not)
        }
        return take(/ *\]/uy) ? null : 'an attribute whose bracket is not closed';
    };
    let inHas = false;
    const place = () => {
        const name = take(/:?[a-z-]*/iuy)[0].toLowerCase();
        if (!PLACES.has(name)) return `the state :${name}`;
        const nth = name.startsWith('nth-');
        const holds = ['not', 'is', 'where', 'has'].includes(name);
        if (!nth && !holds) return null;
        if (!take(/\(/uy)) return unread();
        if (nth) return take(NTH) ? null : unread();
        // The browser takes no :has() inside :has(); in the lists of :is() and :where() it leaves it out and says nothing.
        if (name === 'has' && inHas) return 'something with :has() inside :has()';
        const before = inHas;
        inHas ||= name === 'has';
        const bad = list(name === 'has') ?? (take(/ *\)/uy) ? null : unread());
        inHas = before;
        return bad;
    };
    const compound = () => {
        const from = at;
        if (!take(/\*/uy)) take(NAME);
        for (;;) {
            let bad = null;
            if (take(/[#.]/uy)) bad = take(NAME) ? null : unread();
            else if (take(/\[/uy)) bad = attribute();
            else if (take(/:/uy)) bad = place();
            else return at > from ? null : unread();
            if (bad !== null) return bad;
        }
    };
    const list = (relative) => {
        do {
            take(/ */uy);
            if (relative) take(/[>+~] */uy);
            do {
                const bad = compound();
                if (bad !== null) return bad;
            } while (take(/ *[>+~] *| +(?![ ,)]|$)/uy));
        } while (take(/ *,/uy));
        return null;
    };
    return list(false) ?? (take(/ *$/uy) ? null : unread());
}
