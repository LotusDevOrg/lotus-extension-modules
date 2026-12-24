// SPDX-License-Identifier: MIT
export const ID_RE: RegExp;
export const SUBDOMAINS_OF: readonly string[];
export function matchProblem(pattern: string): string | null;
export function hasUnseen(text: string): boolean;
export function plainLine(text: string): string;
export function plainText(text: string): string;
export const ORIGIN_RE: RegExp;
export function noNumber(platform: string): string;
