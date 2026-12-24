# lotus-extension-modules

Site modules for the Lotus browser extension. This repository is not the
extension itself: it holds the small pieces of code that read a web site's
pages, with their tests. A site module teaches the extension one web site: where the posts, profiles or pages a RANK vote can
be on are, the stable id of each, and where a small vote button fits. The
extension does everything else (the button, the score, the vote, the
wallet, the signing); a module only reads the page.

New here? Start with [Add a new social network to Lotus](doc/ADD-A-NETWORK.md).

This repository holds:

| Path | What |
|---|---|
| `src/modules/` | the modules: X (`twitter.ts`), Wikipedia articles (`wikipedia.ts`), the list (`index.ts`) |
| `sdk/` | what a module returns and the few facts of Lotus it may use, imported as `'lotus-site-sdk'` |
| `test/fixtures/<id>/` | saved pages of each site, with what the module must find on each |
| `test/` | the tests: every module on every saved page (`contract.test.ts`), one file per site |
| `harness/` | the checks and the saved-page loader the tests and the playground use |
| `playground/` | a page that shows a saved page with a mark where each button would go |
| `doc/ADD-A-NETWORK.md` | where to start: adding a network, step by step |
| `doc/SITE-MODULES.md` | the interface and the rules |
| `SECURITY.md` | what stands between a module and harm, and how to report a vulnerability |

The extension itself (wallet, browser node, signing, the content runtime
that places the buttons) is not in this repository. It is built from the
Lotus sources, with the modules of this repository at a pinned commit.
Everything below works with this repository alone.

## Requirements

Git, Node.js 22.13 or later and npm. No browser is needed for the tests
(jsdom), and no account, key or coin.

## Build and test

```sh
git clone https://github.com/LotusDevOrg/lotus-extension-modules.git
cd lotus-extension-modules
npm ci
npm run lint        # source rules: a module only reads the page
npm run typecheck   # tsc, strict
npm test            # vitest: modules on saved pages, the harness, the lint rules
npm run playground  # dist/playground/index.html
npm run check       # all of the above
```

## Playground

`npm run playground` writes one file, `dist/playground/index.html`. Open it
in Chrome or Firefox (from disk, no server needed). Choose a saved page and
a module: the page shows a mark ▲▼ *n* where each button would go and a
dashed outline around each item, with the list of items found and the
checks of `harness/check.ts`. "Open a saved page…" loads a page you saved
yourself. The page shown runs none of its scripts (sandboxed frame) and
loads nothing (the playground's Content-Security-Policy; the browser console
lists what it blocked).

## What you cannot do yet

You cannot see real vote buttons on a live site with this repository: the
buttons need the extension, and the extension is built with a module only
after the module is merged here and pinned in a release (for a module
written outside the project, see "What a contributor cannot do yet" in
[CONTRIBUTING.md](CONTRIBUTING.md)). To check a module
against a live site before that, save the page from your own browser (see
[test/fixtures/README.md](test/fixtures/README.md)) and open it in the
playground.

## Contributing

New site modules are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md),
[doc/SITE-MODULES.md](doc/SITE-MODULES.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md). Do not open a
public issue for it.

## License

MIT, see [LICENSE](LICENSE).
