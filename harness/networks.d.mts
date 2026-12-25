// SPDX-License-Identifier: MIT
export const NUMBERED: readonly string[];
export const READABLE: readonly string[];
export const SITES: { readonly twitter: readonly string[]; readonly telegram: readonly string[] };
export function networkNamed(id: string): boolean;
export function isNewNetwork(platform: unknown): platform is `new:${string}`;
export function newNetworkNotice(platform: unknown): string | null;
export function platformProblem(platform: unknown): string | null;
