// SPDX-License-Identifier: MIT
// The developer extension: ONE module of src/modules in the Lotus
// extension's real buttons, on the live site, with simulated votes.
//
//   npm run dev:extension -- --module <name>          build, then build again at every change
//   npm run dev:extension -- --module <name> --once   build once
//   --node <https address>   the Lotus node scores are read from (default https://lotusia.network)
//   --out <directory>        where to write (default dist/dev-extension)
//
// Writes <out>/chrome and <out>/firefox. The manifest asks for the module's
// own sites and that node, and for no permission.
//
// The module's code is bundled, never run here: it runs in the browser
// only. What the manifest needs of it is read from its source text
// (scripts/module-facts.mjs), after the lint, and a problem stops the build.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, context } from 'esbuild';
import { plainLine, plainText } from '../harness/patterns.mjs';
import { lintSource } from './lint.mjs';
import { FactsError, moduleFacts, moduleFile } from './module-facts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODULES = 'src/modules';
export const DEFAULT_NODE = 'https://lotusia.network';
export const BROWSERS = ['chrome', 'firefox'];

export class DevError extends Error {}

/** The modules there are, by file name. */
function moduleNames(dir) {
    return fs.readdirSync(path.join(dir, MODULES)).filter((f) => f.endsWith('.ts') && f !== 'index.ts').map((f) => f.slice(0, -3)).sort();
}

/** The source files of the modules directory; anything but a regular file is refused. */
function sources(dir) {
    return fs.readdirSync(path.join(dir, MODULES), { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => {
        const f = path.join(e.parentPath, e.name);
        const rel = path.relative(dir, f).split(path.sep).join('/');
        if (!e.isFile()) throw new DevError(`${rel}: not a regular file`);
        return { rel, text: fs.readFileSync(f, 'utf8') };
    });
}

/** The lint of every file of src/modules, then what the module says of itself. Nothing of the module runs. */
export function readModule(dir, name) {
    const files = sources(dir);
    const problems = files.flatMap(({ rel, text }) => lintSource(rel, text).map((p) => `${rel}:${p.line}: ${p.message}`));
    if (problems.length) throw new DevError(problems.map(plainLine).join('\n'));
    const rel = moduleFile(name);
    try {
        return moduleFacts(rel, files.find((f) => f.rel === rel)?.text ?? '');
    } catch (e) {
        throw e instanceof FactsError ? new DevError(e.message) : e;
    }
}

/** The loader of a source file, by its extension. */
const LOADERS = { '.ts': 'ts', '.mjs': 'js' };

/**
 * The bundler reads the sources of this repository through here, and nothing
 * else: a regular .ts or .mjs file of one of these directories. A comment
 * that names a source map is refused, because the bundler would read the
 * files such a map names, wherever they are.
 */
function onlySources(dir) {
    const real = [path.join(root, 'dev-extension'), path.join(root, 'harness'), path.join(root, 'sdk'), path.join(dir, 'sdk'), path.join(dir, MODULES)].filter((d) => fs.existsSync(d)).map((d) => fs.realpathSync(d) + path.sep);
    return {
        name: 'lotus-dev-sources',
        setup(b) {
            b.onLoad({ filter: /.*/ }, (args) => {
                const watchFiles = [args.path];
                const no = (why) => ({ errors: [{ text: plainLine(`${path.relative(dir, args.path).split(path.sep).join('/')}: ${why}`) }], watchFiles });
                const loader = LOADERS[path.extname(args.path)];
                if (args.namespace !== 'file' || !loader || !fs.lstatSync(args.path).isFile() || !real.some((d) => fs.realpathSync(args.path).startsWith(d))) return no(`not a file of ${MODULES}, the SDK or the developer extension`);
                const contents = fs.readFileSync(args.path, 'utf8');
                if (/source(Mapping)?URL/i.test(contents)) return no('it holds a source map comment (sourceMappingURL)');
                return { contents, loader, watchFiles };
            });
        },
    };
}

/** 'lotus-dev-module' is the module (its exported constant); 'lotus-site-sdk' is sdk/. */
function modulePlugin(dir, name) {
    return {
        name: 'lotus-dev-module',
        setup(b) {
            b.onResolve({ filter: /^lotus-site-sdk$/ }, () => ({ path: path.join(dir, 'sdk/index.ts') }));
            b.onResolve({ filter: /^lotus-dev-module$/ }, () => ({ path: name, namespace: 'lotus-dev' }));
            b.onLoad({ filter: /.*/, namespace: 'lotus-dev' }, () => {
                // Read at every build. Checked here too: nothing is bundled that did not pass.
                const watchFiles = [path.join(dir, moduleFile(name))];
                try {
                    const { exportName } = readModule(dir, name);
                    return { contents: `export { ${exportName} as default } from ${JSON.stringify(watchFiles[0])};`, resolveDir: dir, loader: 'js', watchFiles };
                } catch (e) {
                    if (!(e instanceof DevError)) throw e;
                    return { errors: [{ text: plainText(e.message) }], watchFiles, watchDirs: [path.join(dir, MODULES)] };
                }
            });
        },
    };
}

export function manifestFor(browser, facts, node) {
    const server = `${node}/*`;
    return {
        manifest_version: 3,
        name: `Lotus developer extension: ${facts.label}`,
        short_name: 'Lotus dev',
        description: 'Tries one site module in the Lotus vote buttons. Votes are simulated: no wallet, nothing is signed or sent.',
        version: '0.0.1',
        permissions: [],
        host_permissions: browser === 'firefox' ? [...facts.matches, server] : [server],
        content_scripts: [{ matches: facts.matches, js: ['content.js'], run_at: 'document_idle', all_frames: false }],
        background: browser === 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
        content_security_policy: { extension_pages: `default-src 'none'; script-src 'self'; connect-src 'self' ${node}` },
        ...(browser === 'firefox'
            ? { browser_specific_settings: { gecko: { id: 'lotus-developer-extension@localhost', strict_min_version: '140.0' } } }
            : { minimum_chrome_version: '116' }),
    };
}

function checkNode(node) {
    let u;
    try {
        u = new URL(node);
    } catch {
        throw new DevError(`--node ${node}: not an address`);
    }
    if (u.protocol !== 'https:' || u.origin !== node) throw new DevError(`--node ${node}: https://<host>, without a path`);
    return node;
}

/** Write the two extensions from the bundles; build.json last (the extension on the page watches it). */
function write(out, facts, node, bundles) {
    const files = Object.fromEntries(bundles.map((f) => [path.basename(f.path), f.text]));
    const id = crypto.createHash('sha256').update(JSON.stringify([files, facts, node])).digest('hex').slice(0, 16);
    for (const browser of BROWSERS) {
        const dir = path.join(out, browser);
        fs.mkdirSync(dir, { recursive: true });
        // (on the first line: the source map keeps its line numbers)
        for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), `var __LOTUS_DEV_BUILD__=${JSON.stringify(id)};${text}`);
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifestFor(browser, facts, node), null, 4) + '\n');
        fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ build: id }) + '\n');
    }
    return id;
}

/** What is printed after a build. Of a module's texts, nothing that moves the text around it. */
export const builtLine = (facts, id) => plainLine(`built ${facts.label}, for ${facts.matches.join(' ')} (${id})`);

/** Build the developer extension of one module; with `watch`, again at every change. Returns {facts, inputs, stop}. */
export async function devExtension({ module: name, out = path.join(root, 'dist/dev-extension'), node = DEFAULT_NODE, watch = false, dir = root, log = console.log }) {
    checkNode(node);
    const names = moduleNames(dir);
    if (!names.includes(name)) throw new DevError(`no module "${name}" in ${MODULES}: ${names.join(', ')} (npm run new-module -- <name> starts one)`);
    let facts;
    let inputs = [];
    const finish = (r) => {
        if (r.errors.length) return; // esbuild has printed them; the last good build stays
        const now = readModule(dir, name);
        const id = write(out, now, node, r.outputFiles);
        facts = now;
        inputs = Object.keys(r.metafile.inputs);
        log(`${new Date().toTimeString().slice(0, 8)} ${builtLine(now, id)}`);
    };
    const options = {
        entryPoints: [path.join(root, 'dev-extension/content.ts'), path.join(root, 'dev-extension/background.ts')],
        bundle: true,
        write: false,
        outdir: out,
        format: 'iife',
        target: 'es2022',
        charset: 'utf8',
        sourcemap: 'inline',
        metafile: true,
        absWorkingDir: root,
        define: { __LOTUS_DEV_NODE__: JSON.stringify(node) },
        plugins: [modulePlugin(dir, name), onlySources(dir)],
        tsconfigRaw: '{}', // (no tsconfig.json is looked for beside a module)
        logLevel: 'warning',
    };
    if (!watch) {
        finish(await build(options));
        return { facts, inputs, stop: async () => {} };
    }
    options.plugins.push({ name: 'lotus-dev-write', setup: (b) => b.onEnd((r) => {
        try {
            finish(r);
        } catch (e) {
            console.error(e instanceof DevError ? e.message : e);
        }
    }) });
    const ctx = await context(options);
    await ctx.watch();
    return { facts, inputs, stop: () => ctx.dispose() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const arg = (name) => {
        const i = process.argv.indexOf(name);
        return i < 0 ? undefined : process.argv[i + 1];
    };
    try {
        const name = arg('--module');
        if (!name) throw new DevError(`npm run dev:extension -- --module <name>, one of: ${moduleNames(root).join(', ')}`);
        const out = path.resolve(arg('--out') ?? path.join(root, 'dist/dev-extension'));
        const watch = !process.argv.includes('--once');
        console.log(`Lotus developer extension (votes are simulated)
  Chrome:   chrome://extensions, "Developer mode" on, "Load unpacked": ${path.join(out, 'chrome')}
  Firefox:  about:debugging#/runtime/this-firefox, "Load Temporary Add-on": ${path.join(out, 'firefox', 'manifest.json')}${watch ? '\nBuilds again at every change; an open page of the site reloads by itself. Ctrl+C stops.' : ''}`);
        await devExtension({ module: name, out, node: arg('--node') ?? DEFAULT_NODE, watch });
    } catch (e) {
        if (e instanceof DevError) console.error(e.message);
        else if (!e?.errors) console.error(e); // (a build error: esbuild has printed it)
        process.exit(1);
    }
}
