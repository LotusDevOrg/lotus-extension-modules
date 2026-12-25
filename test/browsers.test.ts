// SPDX-License-Identifier: MIT
// @vitest-environment node
// Finding a browser for npm run test:browser.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { snapProblem } from './browser/firefox.mjs';

it("Ubuntu's snap Firefox is told apart: it cannot open the test's folders", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-snap-'));
    try {
        const exe = (name: string, text: string | Buffer) => {
            fs.writeFileSync(path.join(dir, name), text);
            return path.join(dir, name);
        };
        expect(snapProblem('/snap/bin/firefox')).toMatch(/snap.*FIREFOX/s);
        expect(snapProblem(exe('wrapper', '#!/bin/sh\nexec /snap/bin/firefox "$@"\n'))).toMatch(/snap/);
        expect(snapProblem(exe('script', '#!/bin/sh\nexec /opt/firefox/firefox "$@"\n'))).toBeNull();
        expect(snapProblem(exe('program', Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('/snap/bin/firefox')])))).toBeNull();
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
