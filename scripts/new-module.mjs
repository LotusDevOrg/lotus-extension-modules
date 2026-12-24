// SPDX-License-Identifier: MIT
// Starts a site module: npm run new-module -- <name> [--site https://<host>]
//
// Writes a small module that works on a made-up page, that page with what
// the module must find on it, and a test file, and adds the module to
// src/modules/index.ts. `npm run check` passes at once; then make it yours.
// Never replaces a file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ID_RE, ORIGIN_RE, noNumber } from '../harness/patterns.mjs';
import { platforms } from './networks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export class NewModuleError extends Error {}

/** Names a constant of a module file cannot have. */
const RESERVED = /^(await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/;

const moduleText = ({ id, constant, label, site, numbered, platform }) => `// SPDX-License-Identifier: MIT
// ${label}: what can be voted on here, and where its ids come from.
//
// Started by \`npm run new-module\` for a made-up page
// (test/fixtures/${id}/example.html): change every line marked TODO.
import type { Found, ${numbered ? '' : 'RankPlatform, '}SiteModule } from 'lotus-site-sdk';

/** TODO: the element that holds one post. */
const POST = 'article';

/** TODO: the address of a post, here /<profile number>/<post number>. */
const POST_PATH = /^\\/([1-9][0-9]{0,18})\\/([1-9][0-9]{0,18})\\/?$/;

/** The post an element is, or null. When the page does not say which post it is: null, never a guess. */
function postOf(el: Element, url: URL): Found | null {
    // The post's own link: its ids are in the address, not in the text.
    // TODO: 'a[href]:has(time)' fits the made-up page. Find the selector of your site: docs/first-module.md, step 3.
    const links = el.querySelectorAll('a[href]:has(time)');
    if (links.length !== 1) return null;
    const link = links[0];
    const address = new URL(link.getAttribute('href') || '', url);
    const ids = POST_PATH.exec(address.pathname);
    if (address.origin !== '${site}' || !ids) return null;
    return {
        kind: 'post',
        target: { platform: ${platform}, profile: ids[1], post: ids[2] },
        anchor: link, // the button goes...
        place: 'after', // ...after this element
        container: el,
        label: \`profile \${ids[1]} · post \${ids[2]}\`,
    };
}

export const ${constant}: SiteModule = {
    id: '${id}',
    label: '${label}',
    platform: ${platform},${numbered ? '' : ' // no number yet: maintainers assign it in the issue (CONTRIBUTING.md)'}
    origins: ['${site}'],
    matches: ['${site}/*'], // TODO: only the pages that need it
    itemSelector: POST,

    scan(root: ParentNode, url: URL): Found[] {
        return [...root.querySelectorAll(POST)].map((el) => postOf(el, url)).filter((f) => f !== null);
    },

    scanItem(el: Element, url: URL): Found | null {
        return postOf(el, url);
    },
};
`;

const pageText = ({ label, site }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="lotus-fixture-url" content="${site}/home">
<title>${label}, a made-up page</title>
</head>
<body>
<main>
<article><h2>An example post</h2><p>Text.</p><a href="/1001/42"><time>1h</time></a></article>
<article><h2>A post without a link of its own</h2><p>No button here.</p></article>
</main>
</body>
</html>
`;

const expectedText = ({ id }) => JSON.stringify({ found: [{ kind: 'post', key: `${id}/1001/42`, place: 'after', anchor: 'a' }] }, null, 2) + '\n';

const testText = ({ id, constant, site }) => `// SPDX-License-Identifier: MIT
// ${id}: the cases of this site. Every saved page of test/fixtures/${id}/ is
// checked by test/contract.test.ts.
import { describe, expect, it } from 'vitest';
import { keyOf } from '../harness/check';
import { ${constant} } from '../src/modules/${id}';

const URL_ = new URL('${site}/home');
const keys = (html: string) => ${constant}.scan(new DOMParser().parseFromString(html, 'text/html'), URL_).map(keyOf);

describe('${id}', () => {
    it('a post, by the numbers of its own link', () => {
        expect(keys('<article><a href="/1001/42"><time>1h</time></a></article>')).toEqual(['${id}/1001/42']);
    });

    it('no button when the page does not say which post it is', () => {
        expect(keys('<article><p>no link</p></article>')).toEqual([]);
        expect(keys('<article><a href="/a-name/42"><time>1h</time></a></article>')).toEqual([]);
        expect(keys('<article><a href="https://other.example/1001/42"><time>1h</time></a></article>')).toEqual([]);
        expect(keys('<article><a href="/1001/42"><time>1h</time></a><a href="/1002/43"><time>2h</time></a></article>')).toEqual([]);
    });
});
`;

/** Write the files of a new module. Returns their paths. */
export function newModule(name, site = 'https://example.com', dir = root) {
    if (!ID_RE.test(name) || name.endsWith('-') || name.includes('--') || name === 'index') throw new NewModuleError(`"${name}": lower case letters, digits and "-", 2 to 32 characters, like "my-network"`);
    if (!ORIGIN_RE.test(site)) throw new NewModuleError(`--site ${site}: https://<host>, no path`);
    const camel = name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
    const constant = RESERVED.test(camel) ? `${camel}Module` : camel;
    const label = name[0].toUpperCase() + name.slice(1);
    const numbered = platforms(dir).includes(name);
    const o = { id: name, constant, label, site, numbered, platform: numbered ? `'${name}'` : `'${name}' as RankPlatform` };
    const files = {
        [`src/modules/${name}.ts`]: moduleText(o),
        [`test/fixtures/${name}/example.html`]: pageText(o),
        [`test/fixtures/${name}/example.expected.json`]: expectedText(o),
        [`test/${name}.test.ts`]: testText(o),
    };
    for (const f of Object.keys(files)) if (fs.existsSync(path.join(dir, f))) throw new NewModuleError(`${f} exists already; nothing written`);
    const index = path.join(dir, 'src/modules/index.ts');
    const before = fs.readFileSync(index, 'utf8');
    const list = /^export const MODULES: SiteModule\[\] = \[([^\]]*)\];$/m;
    const lastImport = /^import type \{ SiteModule \} from 'lotus-site-sdk';$/m;
    if (!list.test(before) || !lastImport.test(before)) throw new NewModuleError('src/modules/index.ts: the list MODULES is not where it was; nothing written');
    const after = before.replace(lastImport, (m) => `import { ${constant} } from './${name}';\n${m}`).replace(list, (_, l) => `export const MODULES: SiteModule[] = [${l}, ${constant}];`);
    for (const [f, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), text);
    }
    fs.writeFileSync(index, after);
    return { files: Object.keys(files), numbered };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const args = process.argv.slice(2);
    const at = args.indexOf('--site');
    const site = at < 0 ? undefined : args.splice(at, 2)[1];
    try {
        if (args.length !== 1) throw new NewModuleError('npm run new-module -- <name> [--site https://<host>]');
        const { files, numbered } = newModule(args[0], site);
        console.log(`Written:\n${files.map((f) => `  ${f}`).join('\n')}\n  src/modules/index.ts (added to the list)

Next:
  npm test                                        the module on its made-up page
  npm run dev:extension -- --module ${args[0]}    the module in real buttons, on the live site${numbered ? '' : `

Notice: ${noNumber(args[0])}
(CONTRIBUTING.md). Until then the module is built, tested and merged like any other; the extension
takes it once the number is there.`}`);
    } catch (e) {
        console.error(e instanceof NewModuleError ? e.message : e);
        process.exit(1);
    }
}
