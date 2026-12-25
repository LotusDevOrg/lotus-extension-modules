// SPDX-License-Identifier: MIT
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Modules import the SDK as 'lotus-site-sdk' (sdk/index.ts here; the Lotus
// extension points the same name at its own definitions).
export default defineConfig({
    resolve: { alias: { 'lotus-site-sdk': fileURLToPath(new URL('./sdk/index.ts', import.meta.url)) } },
    test: {
        environment: 'jsdom',
        include: ['test/**/*.test.ts'],
        setupFiles: ['./test/setup.ts'],
        // The saved pages and TypeScript's type files take a while on a busy machine.
        testTimeout: 180_000,
    },
});
