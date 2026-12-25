// SPDX-License-Identifier: MIT
export interface Description {
    id: unknown;
    label: unknown;
    platform: unknown;
    origins: unknown;
    matches: unknown;
    /** The names of all the fields the module has. */
    has: readonly string[];
}
export function descriptionProblems(about: Description): Array<[field: string, why: string]>;
export function hostCovers(of: string, host: string): boolean;
export function matchHosts(matches: readonly string[]): string[];
/** The sites of which a module may take every host ("*."). */
export const SUBDOMAINS: readonly string[];
