// SPDX-License-Identifier: MIT
export const RUNTIME_DIR: string;
export const LOCK_FILE: string;
export const FILES: Readonly<Record<string, string>>;
export const OWN: readonly string[];
export const HEADER: string;
export function publicCopy(text: string): string;
export function tokensOf(text: string): string[];
export function withoutComments(text: string): string;
export function importsOf(text: string): Array<string | null>;
export function problemsOf(rel: string, text: string): string[];
export function checkRuntime(dir?: string): string[];
