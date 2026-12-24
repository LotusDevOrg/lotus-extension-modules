# Contributing

Contributions here are **site modules**: more sites where a RANK vote
button appears. The interface and the rules are in
[doc/SITE-MODULES.md](doc/SITE-MODULES.md); read it first. To start, follow
[docs/first-module.md](docs/first-module.md): `npm run new-module -- <name>`
writes a module that works on a made-up page, and `npm run dev:extension --
--module <name>` shows it in real buttons on the live site, with simulated
votes. Everything here works from a clone of this repository alone: no other
repository, account, key or coin is needed. The
[code of conduct](CODE_OF_CONDUCT.md) applies to issues, pull requests and
reviews.

## Before you start

Open an issue with the **New site module** template: the site, what can be
voted on, how each id comes from an address, the RANK platform, the match
patterns. The platforms the Lotus node knows today are twitter, nostr,
telegram, poker and localbusiness; a site outside them votes on entities
(`dns:<host>`, `wd:Q…`) or is a new network, which needs a number in the
Lotus node. The issue settles which.

**A new network does not have to wait for its number.** Write the module
with the network's name; `npm run new-module` does it. Leave
`sdk/index.ts` as it is. `npm run check` passes and says
"`<name>` has no network number yet: maintainers assign it in the issue".
Everything else about the module is tested as usual, and it can be merged.
It goes into the extension once the network has its number.

## One site per pull request

A pull request adds or changes one module, with its saved pages and tests.
Changes to `sdk/` change the extension's interface: discuss them in an
issue first.

## The rules of a module

- It **never signs, never fetches, never reads storage or cookies**, never
  changes the page, never sets timers or listeners, never uses extension
  APIs. It only reads the part of the page that identifies an item.
  `npm run lint` and the tests check this; a pull request that needs an
  exception is discussed in its issue first.
- Ids come from **addresses**, the page's own links or the data the page
  carries about an item, never from text, and never from a name that can
  change hands when the page gives a permanent id. A post id is a number of
  at most 8 bytes.
- **Saved pages and tests are required**: `test/fixtures/<id>/*.html`, each
  with its `.expected.json`, and `test/<id>.test.ts`. Cover the signed-in
  and signed-out markups when they differ, and pages where nothing is to be
  voted on (login, errors). See [test/fixtures/README.md](test/fixtures/README.md)
  for how to save a page.
- **Saved pages are your own capture, reduced and anonymised.** Save each
  page yourself, from your own browser, signed out where possible; do not
  copy a page saved by someone else or taken from another project. Reduce
  it to the elements the module reads (no scripts, styles, images or
  attributes the module does not read). Replace real people's names,
  handles, ids, texts, avatars, counts and dates with examples. No cookie,
  token or session data.
- Imports: `'lotus-site-sdk'` and files of `src/modules` only. Nothing of
  the Lotus wallet (`@wallet/…`, `@shared/…`) is available here, and a
  module never needs it.

## Security

What stands between a module and harm is in [SECURITY.md](SECURITY.md):
every module pull request is reviewed by a maintainer before the merge,
the extension builds only a pinned, hashed commit of this repository, and
the extension checks every message and target itself. The lint and the
tests catch honest mistakes early; they are not a sandbox.

To report a vulnerability, follow [SECURITY.md](SECURITY.md); do not open
a public issue or pull request for it.

## Reviewing a pull request

A pull request is somebody else's code. Where it runs:

| Command | Runs the module's code? |
|---|---|
| `npm test`, `npm run check` | **Yes, in Node**, with everything your account can do: the tests load the modules |
| `npm run dev:extension` | Not on your machine: it lints the module, reads its fields from its text and bundles it. It runs in the browser page |
| `npm run playground`, `npm run lint`, `npm run typecheck` | No: they bundle or read it. The playground page runs it in the browser |
| `npm ci` | It installs what the pull request's `package-lock.json` names |

So reviewers run a pull request's tests **only on GitHub's runners** (CI
does it), never on their own machine. A pull request can also change the
scripts themselves. To try a module in the browser, stay on `main`, take
the one file, read it, and build that:

```sh
git fetch origin pull/<number>/head
git checkout FETCH_HEAD -- src/modules/<name>.ts
npm run dev:extension -- --module <name>
```

Load it in a browser profile of its own, not signed in anywhere: in the
page, a module can reach what the page can.

## Permissions

A module's `matches` become host permissions of the extension. Keep them
as narrow as the site allows (`https://example.com/*`, never `<all_urls>`
or a `*` host). A `*.` host, every subdomain, is for the sites listed as
`SUBDOMAINS_OF` in `harness/patterns.mjs`: name each host, or say in your
issue why the site needs it. No new permission (of any kind) without a
discussion in the issue first.

## Words users see

Write every text a user sees (the module's `label`, the item labels) in
**English**. The extension is in English, French, German, Spanish,
Italian, Russian, Chinese, Filipino, Tagalog, Cebuano and Bahasa
Indonesia: the maintainers add the other ten languages before a release.

## Checks

```sh
npm ci
npm run check          # lint, typecheck, tests, playground build, networks
npm run test:browser   # the developer extension in Chrome and Firefox, on saved pages
```

CI runs the same on every pull request. Look at your saved pages in the
playground too (`npm run playground`), and at your module on the live site
(`npm run dev:extension`): add a screenshot of it to the pull request.

## After the merge

Before a commit of this repository goes into the extension, the maintainers
run `npm run check:release`. It is `npm run check`, and it refuses a module
whose network has no number: without one, no vote can be written.

The maintainers review the module in the extension, add what the extension
needs for the site (content script, host permissions, settings switch and
its words), pin the merged commit in the extension's build, and ship it in
an extension release. For a module written outside the project, the pin and
the release wait for the safety work named in the next section.

## What a contributor cannot do yet

**Have a module written outside the project in a released extension
today.** Such a module is reviewed and merged here; it is built into a
released extension only once the safety work for modules written outside
the project is finished (the read-only page view described in
[SECURITY.md](SECURITY.md)). It comes with a later Lotus release.

## Sign your commits (Developer Certificate of Origin)

Every commit carries a sign-off line:

```
Signed-off-by: Your Name <your.address@example.org>
```

`git commit -s` adds it from your Git name and e-mail. With this line you
certify the [Developer Certificate of Origin 1.1](https://developercertificate.org/):
you wrote the contribution or have the right to submit it under the
license of this repository. No other agreement is asked for. A pull
request whose commits are not signed off is not merged.

## License

By contributing you agree that your contribution is licensed under the
MIT license of this repository ([LICENSE](LICENSE)). New source files
start with the line `// SPDX-License-Identifier: MIT`.
