// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// The language choices of the extension (settings.uiLanguage): one of the
// eleven UI languages, or 'auto' (the browser's). No words here, so the
// background and the content scripts do not bundle the locales to pick one.
export type UiLang = 'en' | 'fr' | 'de' | 'es' | 'it' | 'ru' | 'zh' | 'fil' | 'tl' | 'ceb' | 'id';
export type LangChoice = UiLang | 'auto';
export const UI_LANGS: readonly UiLang[] = ['en', 'fr', 'de', 'es', 'it', 'ru', 'zh', 'fil', 'tl', 'ceb', 'id'];
export const LANG_CHOICES: readonly LangChoice[] = ['auto', ...UI_LANGS];
export function isLangChoice(v: unknown): v is LangChoice {
    return typeof v === 'string' && (LANG_CHOICES as readonly string[]).includes(v);
}

/** Language names a tag may be given as (any case): the language they name. */
const NAMED: Readonly<Record<string, UiLang>> = { tagalog: 'tl', filipino: 'fil', cebuano: 'ceb', bisaya: 'ceb', binisaya: 'ceb', indonesian: 'id' };
/** Primary subtags that are another code of a UI language: "in" is the code Java and old Android gave Indonesian. */
const LEGACY: Readonly<Record<string, UiLang>> = { in: 'id' };

/**
 * One of the UI languages for a browser language tag (navigator.language,
 * a BCP 47 tag; '_' accepted too), else English. The primary subtag decides,
 * never the first two letters: "fil-PH" is Filipino, "fi" is Finnish (English
 * here). Three languages of the Philippines, each its own: fil / fil-PH
 * (Filipino; Chrome and Edge), tl / tl-PH (Tagalog; Firefox's tl locale),
 * ceb / ceb-PH (Bisaya, Cebuano). Read as a string, never through Intl:
 * Intl.getCanonicalLocales('tl') is ['fil'] (a CLDR alias), which would turn
 * Tagalog into Filipino. zh-*, any region or script: simplified Chinese.
 * Indonesian: id, id-ID, and the legacy in / in-ID (Java, older Android).
 */
export function langOf(tag: string | null | undefined): UiLang {
    const t = String(tag || '').trim().toLowerCase();
    if (Object.hasOwn(NAMED, t)) return NAMED[t];
    const primary = t.split(/[-_]/)[0];
    if (Object.hasOwn(LEGACY, primary)) return LEGACY[primary];
    return (UI_LANGS as readonly string[]).includes(primary) ? (primary as UiLang) : 'en';
}

/**
 * The locales to give Intl (dates, times) for a UI language: zh is zh-CN;
 * Bisaya is ['ceb', 'fil'] (a browser without Cebuano data falls back to
 * Filipino, not to its own default); Tagalog is 'tl' (Intl reads it as fil).
 */
export function intlLocales(lang: string): string | string[] {
    if (lang === 'zh') return 'zh-CN';
    if (lang === 'ceb') return ['ceb', 'fil'];
    return lang;
}

/**
 * The extension pages' copy of the chosen language (settings.uiLanguage is the
 * source; the pages read this copy synchronously before drawing). The
 * extension's own origin: X and Wikipedia pages cannot read it (the buttons
 * there get the language from cs:hello).
 */
export const UI_LANG_KEY = 'lotus-ui-lang';

/** Keep the pages' copy of the chosen language ('auto': none). Storage refused: the browser's language. */
export function rememberUiLang(choice: LangChoice): void {
    try {
        if (choice === 'auto' || !isLangChoice(choice)) globalThis.localStorage?.removeItem(UI_LANG_KEY);
        else globalThis.localStorage?.setItem(UI_LANG_KEY, choice);
    } catch {
        // private window, storage blocked: the browser's language
    }
}

/** The language chosen in Settings, from the pages' copy; null: none (or storage refused). */
export function chosenLang(): UiLang | null {
    try {
        const v = globalThis.localStorage?.getItem(UI_LANG_KEY);
        return v && v !== 'auto' && isLangChoice(v) ? (v as UiLang) : null;
    } catch {
        return null;
    }
}
