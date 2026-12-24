// SPDX-License-Identifier: MIT
// What a module may say of itself, as plain patterns: read by the checks of
// the tests (harness/check.ts) and by scripts/module-facts.mjs, which never
// runs a module.

export const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
/** A match pattern for one site: https only, a host (optionally "*." first), a path of printable ASCII characters. */
const MATCH_RE = /^https:\/\/(\*\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})\/[!-~]*$/;
/**
 * The sites a pattern may take every subdomain of ("*."). A list, because
 * the form of a name does not tell a site from what is above it: "*.co.uk"
 * is every site of a country, "*.github.io" every site of a host.
 */
export const SUBDOMAINS_OF = ['wikipedia.org'];
export const ORIGIN_RE = /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/;

/** What is wrong with a match pattern, or null. What it says holds none of the pattern's odd characters. */
export function matchProblem(pattern) {
    const written = `match ${JSON.stringify(pattern).replace(/[^ -~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;
    const m = MATCH_RE.exec(pattern);
    if (!m && /^https:/.test(pattern) && /[^!-~]/.test(pattern)) return `${written}: an address holds letters a-z, digits and signs only; write any other character as the browser sends it, like %E3%83%96`;
    if (!m) return `${written}: https://<host>/<path> of one site only (no <all_urls>, no http:, no "*" host)`;
    if (m[1] && !SUBDOMAINS_OF.includes(m[2])) return `${written}: write each host out, like https://www.${m[2]}/*. "*." is for the sites of SUBDOMAINS_OF in harness/patterns.mjs: say in your issue why this site needs it`;
    return null;
}

/** Characters that are not seen, or that move the text around them: control and format characters. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const hasUnseen = (text) => UNSEEN.test(text);
/** A text of a module, made fit for a terminal: one line, with every such character written as U+…. */
export const plainLine = (text) => [...text].map((c) => (UNSEEN.test(c) ? `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>` : c)).join('');
/** The same for a text of several lines. */
export const plainText = (text) => text.split('\n').map(plainLine).join('\n');

/** What the checks say of a module whose network has no number yet. */
export const noNumber = (platform) => `${platform} has no network number yet: maintainers assign it in the issue`;
