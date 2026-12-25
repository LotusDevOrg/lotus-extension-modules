// SPDX-License-Identifier: MIT
// @vitest-environment node
// This repository is public and holds no part of the Lotus wallet: no
// wallet, vault, key, signing or store-publication code. This test fails
// when such a file, import, dependency or name appears, and when a button
// file copied from the extension is not the one the lock names.
import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { checkNode, devExtension, manifestFor } from '../scripts/dev-extension.mjs';
import { FILES, HEADER, LOCK_FILE, OWN, RUNTIME_DIR, checkRuntime, importsOf, problemsOf, publicCopy, tokensOf, withoutComments } from '../scripts/sync-runtime.mjs';

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', 'dist', 'coverage', '.git']);
const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/;

function files(dir = ROOT): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (SKIP.has(e.name)) return [];
        const p = path.join(dir, e.name);
        return e.isDirectory() ? files(p) : [path.relative(ROOT, p).split(path.sep).join('/')];
    });
}
const ALL = files();
const code = ALL.filter((f) => CODE.test(f));
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// The files that name these things in order to refuse them.
const GUARDS = ['test/no-wallet.test.ts', 'scripts/sync-runtime.mjs', 'scripts/lint.mjs', 'test/lint.test.ts'];

const FILE_NAMES = /(wallet|vault|keystore|keyring|mnemonic|passphrase|secp256k1|schnorr|signer|signing|kdf|argon2|(^|[/_-])(keys?|tx|transaction)\.)|publish-|store-check|release-build|webstore|\.(pem|key|p12|crx|xpi|wasm)$/i;
const NAMES = /\b(secp256k1|schnorr|ecdsa|mnemonic|bip39|bip32|xpriv|xprv|argon2|scrypt|pbkdf2|private_?key|secret_?key|seed_?phrase|sign_?(tx|transaction|message|hash|input)|broadcast_?tx|sendrawtransaction|vault|keystore)\b|chromewebstore\.googleapis|addons\.mozilla\.org\/api|AMO_JWT|CHROME_CLIENT_SECRET|REFRESH_TOKEN/i;

/** Every package the tools may use; a new one is a decision, not a side effect. */
const PACKAGES = ['@types/node', 'esbuild', 'jsdom', 'tldts', 'typescript', 'vite', 'vitest', 'yaml'];
const NODE = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);

describe('no wallet code', () => {
    it('no file of a wallet, a key store or a store publication', () => {
        expect(ALL.filter((f) => FILE_NAMES.test(f) && !GUARDS.includes(f))).toEqual([]);
    });

    it('no import but files of this repository, the SDK, Node and the listed tools', () => {
        const bad: string[] = [];
        for (const f of code) {
            const shipped = /^(src|sdk|harness|dev-extension|playground)\//.test(f) && f !== 'harness/fixtures.ts';
            for (const spec of importsOf(read(f))) {
                const inside = spec?.startsWith('.') && !path.posix.normalize(path.posix.join(path.posix.dirname(f), spec)).startsWith('..');
                if (inside || spec === 'lotus-site-sdk') continue;
                if (spec === 'tldts' && f === 'harness/description.mjs') continue; // not in the developer extension: see below
                if (!shipped && spec && (NODE.has(spec) || PACKAGES.includes(spec.split('/')[0]))) continue;
                bad.push(`${f}: ${spec}`);
            }
        }
        expect(bad).toEqual([]);
    });

    it('no package but the listed tools', () => {
        const pkg = JSON.parse(read('package.json'));
        expect(Object.keys(pkg.devDependencies).sort()).toEqual(PACKAGES);
        for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies']) expect(pkg[k], k).toBeUndefined();
    });

    it('no name of a key, a signature or a store account in the code', () => {
        const bad = code.filter((f) => !GUARDS.includes(f)).flatMap((f) => {
            const m = NAMES.exec(withoutComments(read(f)));
            return m ? [`${f}: ${m[0]}`] : [];
        });
        expect(bad).toEqual([]);
    });
});

describe('the button files copied from the extension', () => {
    it('are the ones the lock names, and nothing else is there', () => {
        expect(checkRuntime()).toEqual([]);
    });

    it('a changed copy, an added file and a missing file are found', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-runtime-'));
        try {
            fs.cpSync(path.join(ROOT, 'dev-extension'), path.join(dir, 'dev-extension'), { recursive: true });
            expect(checkRuntime(dir)).toEqual([]);
            const at = (f: string) => path.join(dir, RUNTIME_DIR, f);
            fs.appendFileSync(at('content/view.ts'), '\n');
            fs.writeFileSync(at('core/example.ts'), 'export {};\n');
            fs.rmSync(at('core/lru.ts'));
            expect(checkRuntime(dir).map((p) => p.replace(/^.*runtime\//, ''))).toEqual([
                'content/view.ts: not the file the lock names (a copy is never edited here)', 'core/lru.ts: missing', 'core/example.ts: not a file this directory may hold',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('are the eight files published with permission, each with the license header', () => {
        const eight = ['content/runtime.ts', 'content/schedule.ts', 'content/view.ts', 'content/words.ts', 'core/format.ts', 'core/lang.ts', 'core/lru.ts', 'core/words.ts'];
        expect(Object.keys(FILES)).toEqual(eight);
        expect(Object.keys(JSON.parse(read(LOCK_FILE)).files)).toEqual(eight);
        expect(HEADER).toContain('SPDX-License-Identifier: MIT');
        for (const f of eight) expect(read(`${RUNTIME_DIR}/${f}`).startsWith(HEADER), f).toBe(true);
    });

    it('are the ones that were reviewed: a file and the lock changed together are found', () => {
        // A maintainer who brings new copies here (npm run sync-runtime) reads them, and writes the new value.
        const REVIEWED = '77b0a729aecc1e67ed6096229635018174e77caf0bdc29c32c49a2ed62c30a7b';
        expect(crypto.createHash('sha256').update(read(LOCK_FILE)).digest('hex')).toBe(REVIEWED);
    });

    it('a copy keeps the code and loses the remarks that mean nothing here', () => {
        const source = [
            '// The buttons (0.3.0, measured by tools/speed.mjs):', '// see the words (ui/one.ts a,', '// ui/two.ts b) of a page (a site).', '/** An amount (core/format.ts). */',
            "const a = '(1.2.3)'; // the look (since 0.2)", 'const b = `(ui/one.ts)`;', '',
        ].join('\n');
        const copy = publicCopy(source);
        expect(copy.slice(HEADER.length)).toBe([
            '// The buttons:', '// see the words of a page (a site).', '/** An amount (core/format.ts). */', "const a = '(1.2.3)'; // the look", 'const b = `(ui/one.ts)`;', '',
        ].join('\n'));
        expect(tokensOf(copy)).toEqual(tokensOf(source));
        expect(tokensOf("const a = '(1.2.4)';")).not.toEqual(tokensOf("const a = '(1.2.3)';"));
    });

    it('a comment that names a release, a file, a path, a branch, a server or a person is refused', () => {
        for (const text of ['since 0.2', 'new in 1.2.3', 'see ui/one.ts', 'in /srv/x/y', 'in ~/x', 'on fix/one', 'at https://example.com/x', 'on 192.0.2.1', 'ask someone@example.com', 'TODO']) {
            expect(problemsOf('core/lru.ts', `// ${text}\n`), text).not.toEqual([]);
        }
        expect(problemsOf('core/lru.ts', '// see core/words.ts: at most 1.2k (18 px box, 1.75 stroke)\n')).toEqual([]);
    });

    it('a file that imports or does more than a button file is refused', () => {
        const bad = (text: string) => problemsOf('content/runtime.ts', text);
        for (const text of [
            "import { send } from '../core/example';", "import { x } from '@wallet/example';", "const m = await import(name);", "import type { K } from '../core/other';",
            "chrome.storage.local.get('v');", "browser.runtime.sendMessage(1);", "fetch('https://example.com');", 'indexedDB.open("v");', 'const privateKey = 1;', 'signTransaction(tx);',
        ]) expect(bad(text), text).not.toEqual([]);
        expect(bad("import { LruTtl } from '../core/lru'; // the wallet's storage.local is not read here")).toEqual([]);
    });
});

describe('the developer extension', () => {
    const own = ['adapter', 'api', 'background', 'content', 'item', 'networks', 'panel', 'scores', 'script'].map((f) => `dev-extension/${f}.ts`);
    const runtime = [...Object.keys(FILES), ...OWN].map((f) => `${RUNTIME_DIR}/${f}`);
    const shared = ['attributes.mjs', 'check.ts', 'description.mjs', 'entity.ts', 'networks.mjs', 'page-view.ts', 'plain.mjs', 'resolve.ts'].map((f) => `harness/${f}`).concat('sdk/index.ts', 'sdk/attributes.ts');

    for (const name of ['twitter', 'wikipedia']) {
        it(`${name}: holds only the files listed here, and asks for no permission`, async () => {
            const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lotus-dev-out-'));
            try {
                const { inputs, facts } = await devExtension({ module: name, out, log: () => {} });
                const allowed = new Set([...own, ...runtime, ...shared, `src/modules/${name}.ts`, 'lotus-build-only:tldts']);
                expect(inputs.filter((f) => !allowed.has(f))).toEqual([]);
                // The list of shared domains is for the build: only its empty stand-in may be named.
                expect(inputs.filter((f) => f.includes('node_modules'))).toEqual([]);
                const manifest = (b: string) => JSON.parse(fs.readFileSync(path.join(out, b, 'manifest.json'), 'utf8'));
                for (const b of ['chrome', 'firefox']) {
                    expect(fs.readdirSync(path.join(out, b)).sort()).toEqual(['background.js', 'build.json', 'content.js', 'manifest.json', 'module.js']);
                    const m = manifest(b);
                    expect(m.permissions).toEqual([]);
                    expect(m.content_scripts.map((c: { matches: string[] }) => c.matches)).toEqual([facts.matches]);
                    for (const k of ['optional_permissions', 'optional_host_permissions', 'externally_connectable', 'web_accessible_resources']) expect(m[k], k).toBeUndefined();
                    expect(m.content_security_policy).toEqual({ extension_pages: "default-src 'none'; script-src 'self'; connect-src 'self' https://lotusia.network" });
                    expect(m.name).toContain('developer extension');
                    expect(m.description).toContain('simulated');
                }
                expect(manifest('chrome').host_permissions).toEqual(['https://lotusia.network/*']);
                expect(manifest('firefox').host_permissions).toEqual([...facts.matches, 'https://lotusia.network/*']);
            } finally {
                fs.rmSync(out, { recursive: true, force: true });
            }
        });
    }
});

it('the node: https, or one on this machine, and nothing wider than its host', () => {
    for (const node of ['https://lotusia.network', 'https://node.example:8443', 'http://127.0.0.1:7123', 'http://localhost:7123']) expect(checkNode(node), node).toBe(node);
    for (const node of ['http://node.example', 'http://192.168.1.4:80', 'http://127.0.0.1.node.example', 'http://user@127.0.0.1:7123', 'https://node.example/', 'https://node.example/api', 'http://127.0.0.1:7123/', 'ftp://127.0.0.1', 'node.example', '']) expect(() => checkNode(node), node).toThrow(/--node/);
    const facts = { exportName: 'demo', id: 'demo', label: 'Demo', platform: 'new:demo', origins: ['https://example.com'], matches: ['https://example.com/*'] };
    const m = manifestFor('firefox', facts, 'http://127.0.0.1:7123') as { host_permissions: string[]; content_security_policy: { extension_pages: string } };
    expect(m.host_permissions).toEqual(['https://example.com/*', 'http://127.0.0.1/*']);
    expect(m.content_security_policy.extension_pages).toMatch(/connect-src 'self' http:\/\/127\.0\.0\.1:7123$/);
});

describe('the workflows on GitHub', () => {
    const DIR = '.github/workflows';
    const workflows = fs.readdirSync(path.join(ROOT, DIR));

    it("run a pull request's code on GitHub's own runners, with no secret and no right to write", () => {
        expect(workflows).toEqual(['ci.yml']);
        for (const f of workflows) {
            const text = read(`${DIR}/${f}`).replace(/^\s*#.*$/gm, '');
            const all = (re: RegExp) => [...text.matchAll(re)].map((m) => m[1].trim());
            // The events, exactly: pull_request_target and workflow_run would run it with the repository's rights.
            expect(/^on:\n((?: .*\n|\n)+)/m.exec(text)?.[1].trim()).toBe('push:\n    branches: [main]\n  pull_request:');
            expect(text).not.toMatch(/pull_request_target|workflow_run|secrets|GITHUB_TOKEN|github\.token/);
            expect(new Set(all(/^\s*runs-on:(.*)$/gm))).toEqual(new Set(['ubuntu-latest']));
            expect(/^permissions:\n((?: +.*\n)+)/m.exec(text)?.[1].trim()).toBe('contents: read');
            expect(all(/^\s*(permissions):/gm)).toHaveLength(1);
            for (const u of all(/^\s*(?:- )?uses:(.*)$/gm)) expect(u).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}( +#.*)?$/);
        }
    });
});
