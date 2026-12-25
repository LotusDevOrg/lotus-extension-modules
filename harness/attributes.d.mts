// SPDX-License-Identifier: MIT
export const ATTRIBUTES: string[];
export const STRUCTURE: readonly string[];
export function attributeAllowed(name: string): boolean;
export function selectorProblem(selector: string): string | null;
