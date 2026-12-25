// SPDX-License-Identifier: MIT
export { ATTRIBUTES, attributeAllowed, selectorProblem } from '../harness/attributes.mjs';
export const GLOBALS: Map<string, string>;
export const SDK_GLOBALS: Map<string, string>;
export const LANGUAGE: Map<string, Set<string>>;
export const SDK_LANGUAGE: Map<string, Set<string>>;
export function globalMessage(name: string): string;
export function memberMessage(name: string, type?: string | null): string;
export function pageMessage(name: string, type: string): string;
export function selectorMessage(selector: string, bad: string): string;
export const SELECTOR_MESSAGE: (method: string) => string;
export const WRITE_MESSAGE: (name: string) => string;
export function ownName(name: string): boolean;
export function fieldMessage(name: string): string | null;
export const COPY_MESSAGE: string;
export const JSON_MESSAGE: string;
export function attributeMessage(call: string, name: string): string;
