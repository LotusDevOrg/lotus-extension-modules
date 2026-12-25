// SPDX-License-Identifier: MIT
export function lintSource(rel: string, text: string, dir?: string): Array<{ line: number; message: string }>;
export function lintTree(dir?: string): string[];
export function releaseCheck(dir?: string): { problems: string[]; skipped: string[] };
export function fileProblem(rel: string): string | null;
