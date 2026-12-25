// SPDX-License-Identifier: MIT
// Copyright (c) 2026 The Lotus developers
// A file of the Lotus extension, published with permission under the MIT license.
// Written by scripts/sync-runtime.mjs: never edit it here.
//
// Amounts as people read them. 1 XPI = 1,000,000 sats.
export const SATS_PER_XPI = 1_000_000;

export function xpi(sats: number, maxDecimals = 6): string {
    const v = sats / SATS_PER_XPI;
    return v.toLocaleString('en-US', { maximumFractionDigits: maxDecimals }) + ' XPI';
}

/** Short form for a score chip: 1.2k, 3.4M (in XPI). */
export function compactXpi(sats: number): string {
    const v = sats / SATS_PER_XPI;
    const a = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (a >= 1e9) return sign + (a / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (a >= 1e6) return sign + (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return sign + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    if (a >= 1 || a === 0) return sign + Math.round(a).toString();
    return sign + a.toFixed(2);
}

const AMOUNT_ERROR = 'Enter an amount in XPI (up to 6 decimals).';
const TYPED = /^(\d+)(?:[.,](\d{1,6}))?$/;
const LINK = /^(\d+)(?:\.(\d{1,6}))?$/;
const MAX_SATS = BigInt(Number.MAX_SAFE_INTEGER);

/** Sats of a trimmed amount matched by `re` (whole part, then 1 to 6 decimals), exactly; refused above Number.MAX_SAFE_INTEGER sats. */
function satsOf(text: string, re: RegExp): number {
    const m = re.exec(text.trim());
    if (!m) throw new Error(AMOUNT_ERROR);
    const sats = BigInt(m[1]) * BigInt(SATS_PER_XPI) + BigInt((m[2] ?? '').padEnd(6, '0'));
    if (sats > MAX_SATS) throw new Error(AMOUNT_ERROR);
    return Number(sats);
}

/**
 * "12.5" XPI typed by the user to sats: spaces around it are trimmed; then
 * digits, optionally one decimal mark ('.' or ',': "1,5" is 1.5 XPI) and 1 to
 * 6 digits, nothing else (no space inside, no grouping, sign or unit); at
 * most Number.MAX_SAFE_INTEGER sats. Throws on anything else.
 */
export function parseXpi(s: string): number {
    return satsOf(s, TYPED);
}

/** The amount of a payment link to sats: as parseXpi, with a dot only (the link format's). */
export function parseXpiLink(s: string): number {
    return satsOf(s, LINK);
}

export function shortTxid(t: string): string {
    return t.length > 16 ? `${t.slice(0, 8)}…${t.slice(-6)}` : t;
}
