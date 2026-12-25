// SPDX-License-Identifier: MIT
// Builds the playground (npm run playground): one file, dist/playground/index.html,
// that opens from disk (file://) with no server. Its Content-Security-Policy allows its
// own script (by hash) and inline styles only, so the saved pages load nothing.
// The saved pages of test/fixtures go into the page as JSON data. The modules
// are linted first, and built like those of the developer extension
// (scripts/module-script.mjs): their code runs in the page only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { ModuleError, checkedFiles, moduleScript } from './module-script.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'test/fixtures');

function saved() {
    const out = {};
    for (const dir of fs.readdirSync(fixtures, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        for (const f of fs.readdirSync(path.join(fixtures, dir.name)).sort()) {
            if (!f.endsWith('.html')) continue;
            const exp = path.join(fixtures, dir.name, f.replace(/\.html$/, '.expected.json'));
            out[`${dir.name}/${f}`] = {
                html: fs.readFileSync(path.join(fixtures, dir.name, f), 'utf8'),
                expected: fs.existsSync(exp) ? JSON.parse(fs.readFileSync(exp, 'utf8')) : null,
            };
        }
    }
    return out;
}

/** The modules of the list, for playground/main.ts. */
async function modules() {
    try {
        console.log('playground: checking src/modules, then building');
        return (await moduleScript(checkedFiles(root, console.log), { file: 'src/modules/index.ts', name: 'MODULES', as: '__LOTUS_MODULES__', sourcemap: false })).text;
    } catch (e) {
        if (!(e instanceof ModuleError)) throw e;
        console.error(e.message);
        process.exit(1);
    }
}

const list = await modules();
const r = await build({
    entryPoints: [path.join(root, 'playground/main.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
    alias: { 'lotus-site-sdk': path.join(root, 'sdk/index.ts') },
    logLevel: 'warning',
});
if (r.warnings.length) throw new Error('playground: the bundler warns of its own script, see above');
const js = `${list}${r.outputFiles[0].text}`;
if (/<\/script|<!--/i.test(js)) throw new Error('playground: the bundle holds "</script" or "<!--", it cannot be inlined');
const hash = crypto.createHash('sha256').update(js, 'utf8').digest('base64');
const csp = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    'img-src data:',
    "frame-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');
// The pages as JSON data, with every "<" written \u003c: no "</script" nor "<!--" in the element.
const data = JSON.stringify(saved()).replace(/</g, '\\u003c');
// In one pass: a saved page that holds one of these marks keeps it as text.
const parts = { CSP: csp, SAVED: data, SCRIPT: js };
const page = fs.readFileSync(path.join(root, 'playground/index.html'), 'utf8').replace(/@(CSP|SAVED|SCRIPT)@/g, (_, part) => parts[part]);
const outDir = path.join(root, 'dist/playground');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'index.html'), page);
console.log(`playground: ${path.relative(process.cwd(), path.join(outDir, 'index.html'))} (${Math.round(page.length / 1024)} KiB), open it in a browser`);
