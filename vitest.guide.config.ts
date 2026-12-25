// SPDX-License-Identifier: MIT
import { defineConfig } from 'vitest/config';

// npm run test:guide: docs/first-module.md, followed in a copy of the
// repository. Apart from `npm test` because it starts a dozen programs.
export default defineConfig({ test: { environment: 'node', include: ['test/guide/*.ts'], hookTimeout: 60_000 } });
