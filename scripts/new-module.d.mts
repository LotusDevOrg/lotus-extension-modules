// SPDX-License-Identifier: MIT
export class NewModuleError extends Error {}
export function newModule(name: string, site?: string, dir?: string): { files: string[]; numbered: boolean };
