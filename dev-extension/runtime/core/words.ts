// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// The one lookup behind the extension's word sets: the word of a key in a language, English when that
// language has none, its {marks} filled. No words here (each set brings its
// own) and no DOM, so the content scripts use it too.
import { chosenLang, langOf } from './lang';

export type Vars = Readonly<Record<string, string | number>>;
export type Dict<K extends string> = Readonly<Partial<Record<K, string>>>;

export interface WordsOptions<K extends string> {
    /**
     * An empty word counts as missing, and English is used (the pages' and
     * the wallet page API's words). Default: only a missing word does.
     */
    emptyIsMissing?: boolean;
    /**
     * How {marks} are filled. 'once' (default): in one pass, a mark whose
     * name `vars` has (`in`) gets its value; any other mark stays as it is.
     * 'each': variable after variable, every `{name}` of the text so far
     * replaced (a value that holds the mark of a later variable is filled
     * too).
     */
    fill?: 'once' | 'each';
    /** The text of a key that English lacks as well (default: none). */
    missing?: (k: K) => string;
}

export interface Words<K extends string> {
    /** The words, by UI language (`en`: every key). */
    readonly dicts: Readonly<Record<string, Dict<K>>>;
    /** The word of `k` in `lang`; English when that language has none (or is not one of the set's). */
    get(k: K, lang: string): string;
    /** get() with its {marks} filled from `vars`. */
    format(k: K, vars: Vars, lang: string): string;
    /**
     * The language of a page: `nav` (a browser language tag) when given;
     * else the one chosen in Settings (core/lang.ts chosenLang), else the
     * browser's. Read by core/lang.ts langOf (zh-any is zh; fil, tl and ceb
     * each their own, tl from its string, never through Intl); English when
     * the set has no words for it.
     */
    lang(nav?: string): string;
}

export function makeWords<K extends string>(dicts: Readonly<Record<string, Dict<K>>>, opts: WordsOptions<K> = {}): Words<K> {
    const en = dicts.en;
    const get = (k: K, lang: string): string => {
        const s = dicts[lang]?.[k];
        if (opts.emptyIsMissing) return (s || en[k]) as string;
        return (s ?? en[k] ?? opts.missing?.(k)) as string;
    };
    const format = (k: K, vars: Vars, lang: string): string => {
        let s = get(k, lang);
        if (opts.fill === 'each') {
            for (const [name, v] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(v));
            return s;
        }
        if (s.indexOf('{') < 0) return s;
        return s.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
    };
    const lang = (nav?: string): string => {
        const l = langOf(nav === undefined ? (chosenLang() ?? globalThis.navigator?.language) : nav);
        return l in dicts ? l : 'en';
    };
    return { dicts, get, format, lang };
}
