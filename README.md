# lotus-extension-modules

Site modules for the Lotus browser extension. This repository is not the
extension itself: it holds the small pieces of code that read a web site's
pages, with their tests. A site module teaches the extension one web site:
where the posts, profiles or pages a RANK vote can be on are, which link is
each one's own, and where a small vote button fits. The extension does
everything else (the button, the score, the vote, the wallet, the signing);
a module only reads the page.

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
| `doc/ADD-A-NETWORK.md` | where to start with a new network, step by step |
| `docs/first-module.md` | from a clone to a working button |
| `dev-extension/` | the developer extension: a module in the real buttons, on the live site, with simulated votes |
| `doc/SITE-MODULES.md` | the interface and the rules |
| `doc/MIGRATE-1-TO-2.md` | a module of version 1 of the interface, before and after |
| `SECURITY.md` | what keeps a module from doing harm, and how to report a vulnerability |

The extension itself (wallet, browser node, signing) is not in this
repository. It is built from the Lotus sources, with the modules of this
repository at a pinned commit. The files that draw its buttons are here as
copies, for the developer extension.
Everything below works with this repository alone.

## Requirements

Git, Node.js 22.13 or later and npm. No browser is needed for
`npm run check` (jsdom), and no account, key or coin.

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
npm run test:browser  # the developer extension in Chrome and Firefox, on saved pages (the browsers it finds)
npm run test:guide    # docs/first-module.md, followed step by step (slow)
```

## Playground

`npm run playground` checks the modules (`npm run lint`) and writes one file,
`dist/playground/index.html`. Open it in Chrome or Firefox (from disk, no
server needed). Choose a saved page and a module: the page shows a mark ▲▼ *n*
where each button would go, a dashed outline around each item and a full blue
one around the link the vote is on, with the list of items found and the checks
of `harness/check.ts`. "Open a saved page…" loads a page you saved yourself. The
page shown runs none of its scripts (sandboxed frame) and loads nothing (the
playground's Content-Security-Policy; the browser console lists what it blocked).

## Trying a module in the browser

```sh
npm run dev:extension -- --module twitter
```

builds an unpacked **developer extension** in `dist/dev-extension`: the
module in the Lotus extension's own buttons, on the live site. Votes are
simulated: a click shows the network, the item, the exact target, its link
and the bytes of the vote; nothing is signed or sent, and there is no
wallet in it. Scores are read from a public Lotus node. It asks for the
module's sites and that node, and for no permission.

[docs/first-module.md](docs/first-module.md) goes from a clone to a working
button on a new site.

Eight files in `dev-extension/runtime` are the extension's own button files,
published with permission, MIT; `npm run sync-runtime` checks them
([which files, and what is not there](dev-extension/README.md)).

## What you cannot do yet

A module written outside the project is reviewed and merged here, and is not
in a released extension yet: see "What a contributor cannot do yet" in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing

New site modules are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md),
[doc/SITE-MODULES.md](doc/SITE-MODULES.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md). Do not open a
public issue for it.

## License

MIT, see [LICENSE](LICENSE).
