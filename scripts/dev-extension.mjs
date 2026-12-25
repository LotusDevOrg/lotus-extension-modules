// SPDX-License-Identifier: MIT
// The developer extension: ONE module of src/modules in the Lotus
// extension's real buttons, on the live site, with simulated votes.
//
//   npm run dev:extension -- --module <name>          build, then build again at every change
//   npm run dev:extension -- --module <name> --once   build once
//   --node <address>         the Lotus node scores are read from: https://<host>, or a node on
//                            this machine, http://127.0.0.1:<port> (default https://lotusia.network)
//   --out <directory>        where to write (default dist/dev-extension)
//
// Writes <out>/chrome and <out>/firefox. The manifest asks for the module's
// own sites and that node, and for no permission.
//
// The module's code is never run here: it runs in the browser only, as a
// script of its own (module.js, scripts/module-script.mjs) next to the
// extension's (content.js, dev-extension/content.ts). What the manifest needs
// of it is read from its source text (scripts/module-facts.mjs), after the
// lint, and a problem stops the build.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { plainLine } from '../harness/plain.mjs';
import { FactsError, moduleFacts, moduleFile } from './module-facts.mjs';
import { ModuleError, checkedFiles, moduleScript, textsNow } from './module-script.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODULES = 'src/modules';
export const DEFAULT_NODE = 'https://lotusia.network';
export const BROWSERS = ['chrome', 'firefox'];
/** Where content.js finds the module that module.js holds. */
const MODULE = '__LOTUS_DEV_MODULE__';

export class DevError extends Error {}

/** The modules there are, by file name. */
function moduleNames(dir) {
    return fs.readdirSync(path.join(dir, MODULES)).filter((f) => f.endsWith('.ts') && f !== 'index.ts').map((f) => f.slice(0, -3)).sort();
}

/** The lint of src/ and sdk/, then what the module says of itself: {files, facts}. Nothing of the module runs. */
export function readModule(dir, name, say) {
    try {
        const files = checkedFiles(dir, say);
        const file = moduleFile(name);
        return { files, facts: moduleFacts(file, files.get(file) ?? '') };
    } catch (e) {
        throw e instanceof FactsError || e instanceof ModuleError ? new DevError(e.message) : e;
    }
}

/** The extension's own scripts are made of regular .ts and .mjs files of these directories, and of nothing else. */
const OWN = ['dev-extension', 'harness', 'sdk'].map((d) => path.join(root, d) + path.sep);
const LOADERS = { '.ts': 'ts', '.mjs': 'js' };
const ownSources = {
    name: 'lotus-dev-sources',
    setup(b) {
        b.onResolve({ filter: /^lotus-site-sdk$/ }, () => ({ path: path.join(root, 'sdk/index.ts') }));
        // harness/description.mjs checks a module's own words with the list of shared domains. The build does that
        // (module-facts.mjs) and nothing in the extension: the list stays out of it.
        b.onResolve({ filter: /^tldts$/ }, () => ({ path: 'tldts', namespace: 'lotus-build-only' }));
        b.onLoad({ filter: /.*/, namespace: 'lotus-build-only' }, () => ({ contents: "export const getDomain = () => { throw new Error('for the build only'); };", loader: 'js' }));
        b.onLoad({ filter: /.*/ }, (args) => {
            const no = (why) => ({ errors: [{ text: plainLine(`${path.relative(root, args.path).split(path.sep).join('/')}: ${why}`) }] });
            const loader = LOADERS[path.extname(args.path)];
            if (args.namespace !== 'file' || !loader || !fs.lstatSync(args.path).isFile() || !OWN.some((d) => args.path.startsWith(d))) return no('not a file of the developer extension or the SDK');
            const contents = fs.readFileSync(args.path, 'utf8');
            // (the bundler would read the files a source map names, wherever they are)
            if (/source(Mapping)?URL/i.test(contents)) return no('it holds a source map comment (sourceMappingURL)');
            return { contents, loader };
        });
    },
};

/** The extension's own scripts, without the module: {scripts: {name: text}, files}. */
async function ownScripts(node) {
    const r = await build({
        entryPoints: [path.join(root, 'dev-extension/content.ts'), path.join(root, 'dev-extension/background.ts')],
        bundle: true,
        write: false,
        outdir: root,
        format: 'iife',
        target: 'es2022',
        charset: 'utf8',
        sourcemap: 'inline',
        metafile: true,
        absWorkingDir: root,
        define: { __LOTUS_DEV_NODE__: JSON.stringify(node) },
        plugins: [ownSources],
        tsconfigRaw: '{}',
        logLevel: 'silent',
    }).catch((e) => ({ errors: e.errors ?? [{ text: String(e) }], warnings: [] }));
    const said = [...r.errors, ...r.warnings].map((x) => plainLine(x.location ? `${x.location.file}:${x.location.line}: ${x.text}` : x.text));
    if (said.length) throw new DevError(said.join('\n'));
    return { scripts: Object.fromEntries(r.outputFiles.map((f) => [path.basename(f.path), f.text])), files: Object.keys(r.metafile.inputs) };
}

export function manifestFor(browser, facts, node) {
    // Without its port: Firefox takes none in a pattern. The policy below names it.
    const { protocol, hostname } = new URL(node);
    const server = `${protocol}//${hostname}/*`;
    return {
        manifest_version: 3,
        name: `Lotus developer extension: ${facts.label}`,
        short_name: 'Lotus dev',
        description: 'Tries one site module in the Lotus vote buttons. Votes are simulated: no wallet, nothing is signed or sent.',
        version: '0.0.1',
        permissions: [],
        host_permissions: browser === 'firefox' ? [...facts.matches, server] : [server],
        content_scripts: [{ matches: facts.matches, js: ['module.js', 'content.js'], run_at: 'document_idle', all_frames: false }],
        background: browser === 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
        content_security_policy: { extension_pages: `default-src 'none'; script-src 'self'; connect-src 'self' ${node}` },
        ...(browser === 'firefox'
            ? { browser_specific_settings: { gecko: { id: 'lotus-developer-extension@localhost', strict_min_version: '140.0' } } }
            : { minimum_chrome_version: '116' }),
    };
}

export function checkNode(node) {
    let u;
    try {
        u = new URL(node);
    } catch {
        throw new DevError(`--node ${node}: not an address`);
    }
    const here = u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname);
    if ((u.protocol !== 'https:' && !here) || u.origin !== node) throw new DevError(`--node ${node}: https://<host>, or http://127.0.0.1:<port> for a node on this machine; without a path`);
    return node;
}

/** Write the two extensions; build.json last (the extension on the page watches it). */
function write(out, facts, node, scripts, module) {
    const id = crypto.createHash('sha256').update(JSON.stringify([scripts, module, facts, node])).digest('hex').slice(0, 16);
    for (const browser of BROWSERS) {
        const dir = path.join(out, browser);
        fs.mkdirSync(dir, { recursive: true });
        // The module's script as it was checked. Before the others, the build they are of (on the first line: the source map keeps its line numbers).
        fs.writeFileSync(path.join(dir, 'module.js'), module);
        for (const [f, text] of Object.entries(scripts)) fs.writeFileSync(path.join(dir, f), `var __LOTUS_DEV_BUILD__=${JSON.stringify(id)};${text}`);
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifestFor(browser, facts, node), null, 4) + '\n');
        fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ build: id }) + '\n');
    }
    return id;
}

/** What is printed after a build. Of a module's texts, nothing that moves the text around it. */
export const builtLine = (facts, id) => plainLine(`built ${facts.label}, for ${facts.matches.join(' ')} (${id})`);

const LOOK_MS = 500;

/**
 * Build the developer extension of one module; with `watch`, again at every
 * change of src/ or sdk/ (its own files are read once). Returns {facts,
 * inputs, stop}: `inputs`, the files it is made of.
 */
export async function devExtension({ module: name, out = path.join(root, 'dist/dev-extension'), node = DEFAULT_NODE, watch = false, dir = root, log = console.log }) {
    checkNode(node);
    const names = moduleNames(dir);
    if (!names.includes(name)) throw new DevError(`no module "${name}" in ${MODULES}: ${names.join(', ')} (npm run new-module -- <name> starts one)`);
    const say = (line) => log(`${new Date().toTimeString().slice(0, 8)} ${line}`);
    let own = null;
    const once = async () => {
        const { files, facts } = readModule(dir, name, say);
        own ??= await ownScripts(node);
        const module = await moduleScript(files, { file: moduleFile(name), name: facts.exportName, as: MODULE }).catch((e) => {
            throw e instanceof ModuleError ? new DevError(e.message) : e;
        });
        say(builtLine(facts, write(out, facts, node, own.scripts, module.text)));
        return { facts, inputs: [...new Set([...own.files, ...module.files])] };
    };
    say(`checking ${MODULES} and building: this can take a minute on a busy machine`);
    if (!watch) return { ...(await once()), stop: async () => {} };

    let seen = textsNow(dir);
    let last = { facts: undefined, inputs: [] };
    const attempt = async () => {
        try {
            last = await once();
        } catch (e) {
            log(e instanceof DevError ? e.message : String(e?.stack ?? e));
            say('not built. The next change is built again.');
        }
    };
    await attempt();
    let stopped = false;
    let timer = null;
    let running = Promise.resolve();
    const look = async () => {
        const now = textsNow(dir);
        if (now !== seen) {
            seen = now;
            say('changed: checking and building');
            await attempt();
        }
        if (!stopped) timer = setTimeout(next, LOOK_MS);
    };
    const next = () => { running = look(); };
    timer = setTimeout(next, LOOK_MS);
    return {
        ...last,
        stop: async () => {
            stopped = true;
            clearTimeout(timer);
            await running;
        },
    };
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
        console.error(e instanceof DevError ? e.message : e);
        process.exit(1);
    }
}
