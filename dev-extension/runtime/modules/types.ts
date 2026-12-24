// SPDX-License-Identifier: MIT
// The module interface, under the name the button runtime imports it by.
import type { SiteModule as Module } from 'lotus-site-sdk';

export type { EntityTargetRef, Found, RankTargetRef } from 'lotus-site-sdk';

export interface SiteModule extends Module {
    /** A field the runtime may ask for and modules of this repository do not have: page-level elements to watch. */
    pageWatch?: string;
}
