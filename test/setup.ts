// SPDX-License-Identifier: MIT
// jsdom has no CSS.escape; browsers do, and modules may use it.
import { cssEscape } from '../harness/css-escape';

const g = globalThis as unknown as { CSS?: { escape?: (s: string) => string } };
if (!g.CSS) g.CSS = {};
if (typeof g.CSS.escape !== 'function') g.CSS.escape = cssEscape;
