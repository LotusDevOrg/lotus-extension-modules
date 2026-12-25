// SPDX-License-Identifier: MIT
export interface ModuleFacts {
    exportName: string;
    id: string;
    label: string;
    platform: string;
    origins: string[];
    matches: string[];
}
export class FactsError extends Error {}
export function moduleFacts(rel: string, text: string): ModuleFacts;
export function moduleFile(name: string): string;
