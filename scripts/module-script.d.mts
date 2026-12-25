// SPDX-License-Identifier: MIT
export class ModuleError extends Error {}
export function checkedFiles(dir?: string, say?: (line: string) => void): Map<string, string>;
export function textsNow(dir?: string): string;
export function moduleScript(files: ReadonlyMap<string, string>, of: { file: string; name: string; as: string; sourcemap?: 'inline' | false }): Promise<{ text: string; files: string[] }>;
export function scriptProblems(text: string, as: string): string[];
