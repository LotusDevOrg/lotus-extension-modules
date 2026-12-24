// SPDX-License-Identifier: MIT
// npm run update-expected: writes test/fixtures/<id>/*.expected.json from
// what the modules find now. Read the diff before committing it.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = spawnSync(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', 'test/contract.test.ts'], { cwd: root, stdio: 'inherit', env: { ...process.env, LOTUS_UPDATE_EXPECTED: '1' } });
process.exit(r.status ?? 1);
