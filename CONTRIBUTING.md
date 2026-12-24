# Contributing

Contributions here are **site modules**: more sites where a RANK vote
button appears. The interface and the rules are in
[doc/SITE-MODULES.md](doc/SITE-MODULES.md); read it first. Everything here
works from a clone of this repository alone: no other repository, account,
key or coin is needed. The [code of conduct](CODE_OF_CONDUCT.md) applies to
issues, pull requests and reviews.

## Before you start

Open an issue with the **New site module** template: the site, what can be
voted on, how each id comes from an address, the RANK platform, the match
patterns. The platforms the Lotus node knows today are twitter, nostr,
telegram, poker and localbusiness; a site outside them votes on entities
(`dns:<host>`, `wd:Q…`) or needs a new platform byte in the Lotus node.
The issue settles which. You can save pages and write the module meanwhile:
for a new platform, add its id to `RANK_PLATFORMS` in `sdk/index.ts` in
your branch.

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
- Ids come from **addresses** or the page's own links, never from text. A
  post id is a number of at most 8 bytes.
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

## Permissions

A module's `matches` become host permissions of the extension. Keep them
as narrow as the site allows (`https://example.com/*`, never `<all_urls>`
or a `*` host). No new permission (of any kind) without a discussion in the
issue first.

## Words users see

Write every text a user sees (the module's `label`, the item labels) in
**English**. The extension is in English, French, German, Spanish,
Italian, Russian, Chinese, Filipino, Tagalog, Cebuano and Bahasa
Indonesia: the maintainers add the other ten languages before a release.

## Checks

```sh
npm ci
npm run check   # lint, typecheck, tests, playground build
```

CI runs the same on every pull request. Look at your saved pages in the
playground too (`npm run playground`).

## After the merge

The maintainers review the module in the extension, add what the extension
needs for the site (content script, host permissions, settings switch and
its words), pin the merged commit in the extension's build, and ship it in
an extension release. For a module written outside the project, the pin and
the release wait for the safety work named in the next section.

## What a contributor cannot do yet

- **See real buttons on a live site before a release.** The buttons need
  the extension, and this repository does not build it. The playground on
  your saved pages is the way to see your module at work.
- **Have a module written outside the project in a released extension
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
