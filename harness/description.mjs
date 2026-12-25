// SPDX-License-Identifier: MIT
// What a module says about itself: its id, its label, its network and its
// sites. The lint reads it from the text of the file (scripts/shapes.mjs), and
// the checks from the module when it runs (harness/check.ts): the same rules.
import { getDomain } from 'tldts';
import { SITES, isNewNetwork, networkNamed, platformProblem } from './networks.mjs';
import { plainLine } from './plain.mjs';

const ID = /^[a-z][a-z0-9-]{1,31}$/;
/** A match pattern for one site: https only, a host (optionally "*." first), a path of printable ASCII characters. */
const MATCH = /^https:\/\/((?:\*\.)?(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9])\/[!-~]*$/;
/**
 * The sites of which a module may take every host ("*.wikipedia.org": one for
 * each language). Kept by a maintainer, who adds a site here in a change of its
 * own, after reading who can have a host under it. A list and not a rule:
 * *.amazonaws.com and *.core.windows.net look like one site too, and hold
 * those of thousands of people.
 */
export const SUBDOMAINS = ['wikipedia.org'];
const ORIGIN = /^https:\/\/((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9])$/;

/** Is the host `host` one of those the pattern host `of` stands for ("x.com", "*.wikipedia.org")? */
export function hostCovers(of, host) {
    return of.startsWith('*.') ? host === of.slice(2) || host.endsWith(of.slice(1)) : host === of;
}

/** The hosts of the match patterns ("x.com", "*.wikipedia.org"). */
export function matchHosts(matches) {
    return matches.flatMap((m) => MATCH.exec(m)?.[1] ?? []);
}

function idProblem(id, platform) {
    // A name every object has (constructor) finds something in any table of modules.
    if (typeof id !== 'string' || !ID.test(id) || id in {}) return `id "${id}": lower case letters, digits and "-", 2 to 32 characters, a letter first, and not a name of the language`;
    if (networkNamed(id) && platform !== id && platform !== `new:${id}`) return `id "${id}": that is the name of another network. Take the name of this one.`;
    return null;
}

// ── the label ───────────────────────────────────────────────────────────
// The one text of a module that people read, in the settings: real letters,
// whatever the language. None that is there to look like another one: a word
// is of one alphabet, and is not made of Cyrillic or Greek letters that all
// read as Latin ones.
const SIGNS = " ().,:&+!'’/–-";
/** Signs of Japanese writing, for a label with Japanese in it: note（ノート）, カクヨム・小説. */
const JAPANESE_SIGNS = '（）・';
const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Letters and digits: 0 to 9 in any label, the digits of another alphabet with its letters. */
const CHARACTER = /[\p{L}\p{M}\p{Nd}〇]/u;
const HIDDEN = /\p{Default_Ignorable_Code_Point}/u;
/** Latin with the accents of Europe's languages and of Vietnamese; Japanese, Chinese and Korean, which stand beside it (LINEマンガ). */
const LATIN = /[A-Za-zÀ-ÖØ-öø-ſƠơƯưȘ-țḀ-ỿ]/u;
const EAST_ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー가-힣]/u;
const ALPHABETS = [
    LATIN, EAST_ASIAN, /\p{scx=Cyrillic}/u, /\p{scx=Greek}/u, /\p{scx=Arabic}/u, /\p{scx=Hebrew}/u, /\p{scx=Devanagari}/u, /\p{scx=Bengali}/u, /\p{scx=Tamil}/u, /\p{scx=Telugu}/u, /\p{scx=Thai}/u,
];
const LIKE_LATIN = /^[АВЕЅІЈКМНОРСТХҮԚԜаеѕіјорсухһԁԛԝΑΒΕΖΗΙΚΜΝΟΡΤΥΧανορυχϲ]+$/u;
/** The one way two writings share a word: Latin letters, then letters of the others, or the reverse. Between Latin letters there is never another. */
const TWO_RUNS = new RegExp(`^(?:${LATIN.source}+(${EAST_ASIAN.source})${EAST_ASIAN.source}*|${EAST_ASIAN.source}*(${EAST_ASIAN.source})${LATIN.source}+)$`, 'u');
/** Where the two meet, those that pass for a Latin letter: l, J, O, I, T. (And ー, which follows a kana.) */
const LIKE_A_LETTER = /[丨亅丿ノ〇口ロ工エト卜ー]/u;

function wordProblem(word, label) {
    // Digits other than 0 to 9: with letters of their alphabet, and of no other.
    const letters = word.replace(/\p{Nd}/gu, '');
    for (const digit of word.match(/\p{Nd}/gu) ?? []) {
        if (/[0-9]/.test(digit)) continue;
        const own = ALPHABETS.find((a) => a.test(digit));
        if (!own || [...letters].some((c) => !own.test(c)) || ![...label].some((c) => /\p{L}/u.test(c) && own.test(c))) return MIXED;
    }
    // The letters, as if there were no digit: О2 is made of a Cyrillic О.
    if (!letters) return null;
    if (LIKE_LATIN.test(letters)) return MIXED;
    if (ALPHABETS.some((a) => [...letters].every((c) => a.test(c)))) return null;
    const two = TWO_RUNS.exec(letters);
    if (!two) return MIXED;
    const edge = two[1] ?? two[2];
    return LIKE_A_LETTER.test(edge) ? `"${edge}" beside a Latin letter can be taken for one: put a space between them` : null;
}
const MIXED = 'mixes alphabets, or has letters that can be taken for others. One alphabet in each word; if the site is written that way, say so in your issue.';

function labelProblem(label) {
    if (typeof label !== 'string' || !label.trim()) return 'label: empty';
    const said = `label ${JSON.stringify(label)}`;
    const asPeople = `${said}: the name of the site as people write it: letters, digits and plain signs, 40 characters at most`;
    const code = (c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    const hidden = [...label].find((c) => HIDDEN.test(c));
    if (hidden) return `${said}: ${code(hidden)} does not show: take it out`;
    if (label !== label.trim() || label.length > 40) return asPeople;
    const signs = JAPANESE.test(label) ? SIGNS + JAPANESE_SIGNS : SIGNS;
    const good = (c) => signs.includes(c) || (CHARACTER.test(c) && c !== '丨' && !HIDDEN.test(c) && c.normalize('NFKC') === c);
    for (const c of label) {
        if (good(c)) continue;
        const plain = c.normalize('NFKC');
        const instead = plain !== c && [...plain].every(good) ? `write ${JSON.stringify(plain)}` : `not for a label. Besides letters and digits it holds ${[...signs.trim()].join(' ')}`;
        return `${said}: "${c}" (${code(c)}): ${instead}`;
    }
    // An accent written apart from its letter.
    if (label.normalize('NFC') !== label) return asPeople;
    for (const word of label.match(/[\p{L}\p{M}\p{Nd}〇]+/gu) ?? []) {
        const why = wordProblem(word, label);
        if (why) return `${said}: "${word}": ${why}`;
    }
    return null;
}

// ── the sites ───────────────────────────────────────────────────────────

function matchProblem(match, platform) {
    const host = typeof match === 'string' ? MATCH.exec(match)?.[1] : undefined;
    if (!host && /^https:.*[^!-~]/su.test(match)) return `match "${match}": an address holds letters a-z, digits and signs only; write any other character as the browser sends it, like %E3%83%96`;
    if (!host) return `match "${match}": https://<host>/<path> of one site only (no <all_urls>, no http:, no "*" host)`;
    if (host.startsWith('*.')) {
        const site = host.slice(2);
        // *.co.uk, *.github.io: every site of everybody there.
        if (getDomain(site, { allowPrivateDomains: true }) === null) return `match "${match}": ${site} is shared by the sites of many people. Write the host of one site.`;
        if (!SUBDOMAINS.includes(site)) return `match "${match}": "*." asks for every host under ${site}. Write one host for each pattern (https://www.${site}/*). When the site has one for each user or language, say in your issue which hosts there are and who can have one: a maintainer then adds ${site} to SUBDOMAINS (harness/description.mjs).`;
    }
    for (const [network, sites] of Object.entries(SITES)) {
        const there = sites.some((s) => hostCovers(host, s));
        if (platform === network && !sites.includes(host)) return `match "${match}": ${host} is not a site of ${network} (${sites.join(', ')}). Write the platform of this site, or say in your issue what of ${network} is there.`;
        if (isNewNetwork(platform) && there) return `match "${match}": ${host} is a site of ${network}, which has a number: write platform: '${network}', or take the site out.`;
    }
    return null;
}

/**
 * What is wrong with what a module says about itself, by field: [field, what
 * to change] for each. `about`: {id, label, platform, origins, matches}, and
 * `has`: the names of all its fields.
 */
export function descriptionProblems({ id, label, platform, origins, matches, has }) {
    const out = [];
    const say = (field, why) => {
        if (why) out.push([field, plainLine(why)]);
    };
    say('id', idProblem(id, platform));
    say('label', labelProblem(label));
    say('platform', platformProblem(platform));
    const list = Array.isArray(matches) ? matches : [];
    if (!list.length) say('matches', 'matches: at least one match pattern');
    for (const m of list) say('matches', matchProblem(m, platform));
    if (new Set(list).size !== list.length) say('matches', 'matches: a pattern is there twice');
    const hosts = matchHosts(list);
    for (const o of Array.isArray(origins) ? origins : [null]) {
        const host = typeof o === 'string' ? ORIGIN.exec(o)?.[1] : undefined;
        if (!host) say('origins', `origin "${o}": https://<host>, no path, no "*"`);
        else if (!hosts.some((h) => hostCovers(h, host))) say('origins', `origin "${o}": not covered by any match pattern`);
    }
    if (Array.isArray(origins) && new Set(origins).size !== origins.length) say('origins', 'origins: an origin is there twice');
    if (!has.includes('scan')) say('scan', 'scan: missing');
    if (has.includes('scanItem') && !has.includes('itemSelector')) say('scanItem', 'scanItem without itemSelector');
    if (has.includes('itemSelector') && !has.includes('scanItem')) say('itemSelector', 'itemSelector without scanItem');
    if (has.includes('scanPage') && !has.includes('scanItem')) say('scanPage', 'scanPage without scanItem (the runtime calls scanPage only for incremental modules)');
    return out;
}
