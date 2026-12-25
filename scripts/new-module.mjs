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
import { descriptionProblems } from '../harness/description.mjs';
import { NUMBERED, SITES, newNetworkNotice } from '../harness/networks.mjs';
import { plainText } from '../harness/plain.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export class NewModuleError extends Error {}

/** Names a constant of a module file cannot have. */
const RESERVED = /^(await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/;

/** The made-up post of a new page, for the networks whose links harness/resolve.ts reads (READABLE, harness/networks.mjs), and for a new one. */
const POSTS = {
    twitter: { href: '/example/status/42', path: String.raw`/^\/[A-Za-z0-9_]{1,15}\/status\/[1-9][0-9]{0,18}$/`, wrong: '/example/likes', other: '/example/status/43', expected: { kind: 'post', profile: 'example', post: '42', claimed: ['profile'], author: 'as_written' } },
    telegram: { href: '/c/1234567890/42', path: String.raw`/^\/c\/[1-9][0-9]{9}\/[1-9][0-9]{0,18}$/`, wrong: '/c/a-name/42', other: '/c/1234567890/43', expected: { kind: 'message', profile: '-1001234567890', post: '42', claimed: [] } },
};
const NEW_POST = { href: '/1001/42', path: String.raw`/^\/[1-9][0-9]{0,18}\/[1-9][0-9]{0,18}$/`, wrong: '/a-name/42', other: '/1001/43' };

const moduleText = ({ id, constant, label, site, isNew, platform, post }) => `// SPDX-License-Identifier: MIT
// ${label}: what can be voted on here, and the link that leads to it.
//
// Started by \`npm run new-module\` for a made-up page
// (test/fixtures/${id}/example.html): change every line marked TODO.
import { SDK_VERSION, type Found, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';

const SITE = '${site}';

/** TODO: the element that holds one post. */
const POST = 'article';

/** TODO: in it, the post's own link. This one (a link with the date in it) fits the made-up page: docs/first-module.md, step 3, shows how to find yours. */
const OWN_LINK = 'a[href]:has(time)';

/** TODO: the address of a post, here ${post.href}. */
const POST_PATH = ${post.path};

/** The post an element is, or null. When the page does not say which post it is: null, never a guess. */
function postOf(el: PageElement): Found | null {
    const links = el.querySelectorAll(OWN_LINK);
    if (links.length !== 1) return null;
    const link = links[0];
    const address = new URL(link.getAttribute('href') ?? '', SITE);
    if (address.origin !== SITE || !POST_PATH.test(address.pathname)) return null;
    return {
        kind: 'post',
        link, // what is voted on: the extension reads it from this link's address
        anchor: link, // the button goes...
        place: 'after', // ...after this element
        container: el,
    };
}

export const ${constant}: SiteModule = {
    sdk: SDK_VERSION,
    id: '${id}',
    label: '${label}',
    platform: '${platform}',${isNew ? ' // a network without a number yet: doc/SITE-MODULES.md' : ''}
    origins: ['${site}'],
    matches: ['${site}/*'], // TODO: only the pages that need it
    itemSelector: POST,

    scan(page: Page): Found[] {
        return page.querySelectorAll(POST).map((el) => postOf(el)).filter((f) => f !== null);
    },

    scanItem(el: PageElement): Found | null {
        return postOf(el);
    },
};
`;

const pageText = ({ label, site, post }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="lotus-fixture-url" content="${site}/home">
<title>${label}, a made-up page</title>
</head>
<body>
<main>
<article><h2>An example post</h2><p>Text.</p><a href="${post.href}"><time>1h</time></a></article>
<article><h2>A post without a link of its own</h2><p>No button here.</p></article>
</main>
</body>
</html>
`;

const expectedText = ({ site, post }) => JSON.stringify({ found: [{ ...(post.expected ?? { kind: 'post', link: site + post.href }), button: { place: 'after', anchor: 'a' } }] }, null, 2) + '\n';

const testText = ({ id, constant, site, post }) => `// SPDX-License-Identifier: MIT
// ${id}: the cases of this site. Every saved page of test/fixtures/${id}/ is
// checked by test/contract.test.ts.
import { describe, expect, it } from 'vitest';
import { scanPage } from '../harness/check';
import { elementOf } from '../harness/page-view';
import { ${constant} } from '../src/modules/${id}';

const URL_ = new URL('${site}/home');
/** The links the module points at. */
const links = (html: string) => scanPage(${constant}, new DOMParser().parseFromString(html, 'text/html'), URL_).map((f) => elementOf(f.link)?.getAttribute('href'));

describe('${id}', () => {
    it('a post, by its own link', () => {
        expect(links('<article><a href="${post.href}"><time>1h</time></a></article>')).toEqual(['${post.href}']);
    });

    it('no button when the page does not say which post it is', () => {
        expect(links('<article><p>no link</p></article>')).toEqual([]);
        expect(links('<article><a href="${post.wrong}"><time>1h</time></a></article>')).toEqual([]);
        expect(links('<article><a href="https://other.example${post.href}"><time>1h</time></a></article>')).toEqual([]);
        expect(links('<article><a href="${post.href}"><time>1h</time></a><a href="${post.other}"><time>2h</time></a></article>')).toEqual([]);
    });
});
`;

/** Write the files of a new module. Returns their paths, and whether its network is a new one. */
export function newModule(name, site = `https://${NUMBERED.includes(name) && SITES[name] ? SITES[name][0] : 'example.com'}`, dir = root) {
    const camel = name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
    const constant = RESERVED.test(camel) ? `${camel}Module` : camel;
    const label = name.slice(0, 1).toUpperCase() + name.slice(1);
    const isNew = !NUMBERED.includes(name);
    const platform = isNew ? `new:${name}` : name;
    const problems = descriptionProblems({ id: name, label, platform, origins: [site], matches: [`${site}/*`], has: ['scan', 'scanItem', 'itemSelector'] }).map(([, why]) => why);
    if (name === 'index') problems.push('"index" is the list of the modules: choose another name');
    if (problems.length) throw new NewModuleError(plainText([...new Set(problems)].join('\n')));
    const o = { id: name, constant, label, site, isNew, platform, post: isNew ? NEW_POST : POSTS[name] };
    const files = {
        [`src/modules/${name}.ts`]: moduleText(o),
        [`test/fixtures/${name}/example.html`]: pageText(o),
        [`test/fixtures/${name}/example.expected.json`]: expectedText(o),
        [`test/${name}.test.ts`]: testText(o),
    };
    for (const f of Object.keys(files)) if (fs.existsSync(path.join(dir, f))) throw new NewModuleError(`${f} exists already; nothing written`);
    const index = path.join(dir, 'src/modules/index.ts');
    const before = fs.readFileSync(index, 'utf8');
    const list = /^export const MODULES: readonly SiteModule\[\] = \[([^\]]*)\];$/m;
    const lastImport = /^import type \{ SiteModule \} from 'lotus-site-sdk';$/m;
    if (!list.test(before) || !lastImport.test(before)) throw new NewModuleError('src/modules/index.ts: the list MODULES is not where it was; nothing written');
    const after = before.replace(lastImport, (m) => `import { ${constant} } from './${name}';\n${m}`).replace(list, (_, l) => `export const MODULES: readonly SiteModule[] = [${l}, ${constant}];`);
    for (const [f, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), text);
    }
    fs.writeFileSync(index, after);
    return { files: Object.keys(files), isNew };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const args = process.argv.slice(2);
    const at = args.indexOf('--site');
    const site = at < 0 ? undefined : args.splice(at, 2)[1];
    try {
        if (args.length !== 1) throw new NewModuleError('npm run new-module -- <name> [--site https://<host>]');
        const { files, isNew } = newModule(args[0], site);
        console.log(`Written:\n${files.map((f) => `  ${f}`).join('\n')}\n  src/modules/index.ts (added to the list)

Next:
  npm test                                        the module on its made-up page
  npm run dev:extension -- --module ${args[0]}    the module in real buttons, on the live site${isNew ? `

Notice: ${newNetworkNotice(`new:${args[0]}`)}. Until then the module is built, tested
and merged like any other, and the extension leaves it out (doc/SITE-MODULES.md).` : ''}`);
    } catch (e) {
        console.error(e instanceof NewModuleError ? e.message : e);
        process.exit(1);
    }
}
