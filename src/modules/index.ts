// SPDX-License-Identifier: MIT
import { twitter } from './twitter';
import { wikipedia } from './wikipedia';
import type { SiteModule } from 'lotus-site-sdk';

/** Every site module (doc/SITE-MODULES.md: adding one). */
export const MODULES: readonly SiteModule[] = [twitter, wikipedia];

export function moduleById(id: string): SiteModule | undefined {
    return MODULES.find((m) => m.id === id);
}
