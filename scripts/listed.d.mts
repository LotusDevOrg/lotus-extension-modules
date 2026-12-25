// SPDX-License-Identifier: MIT
export interface Listed {
    built: Array<{ name: string; file: string; platform: string }>;
    skipped: string[];
    problems: string[];
}
export function listedModules(dir: string, options: { files: ReadonlySet<string>; bundled?: (dir: string, file: string, read: string[]) => string[] }): Listed;
