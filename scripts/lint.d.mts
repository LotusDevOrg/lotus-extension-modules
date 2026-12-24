// SPDX-License-Identifier: MIT
export function lintSource(rel: string, text: string): Array<{ line: number; message: string }>;
export function lintTree(dir?: string): string[];
