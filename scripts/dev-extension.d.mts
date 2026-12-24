// SPDX-License-Identifier: MIT
import type { ModuleFacts } from './module-facts.mjs';
export const DEFAULT_NODE: string;
export const BROWSERS: readonly string[];
export class DevError extends Error {}
export function readModule(dir: string, name: string): ModuleFacts;
export function manifestFor(browser: string, facts: Pick<ModuleFacts, 'label' | 'matches'>, node: string): Record<string, unknown>;
export function builtLine(facts: ModuleFacts, id: string): string;
export function devExtension(options: { module: string; out?: string; node?: string; watch?: boolean; dir?: string; log?: (line: string) => void }): Promise<{ facts: ModuleFacts; inputs: string[]; stop: () => Promise<void> }>;
