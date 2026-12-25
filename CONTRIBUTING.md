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
voted on, which link of the page is each item's own and what its address
looks like, the RANK platform, the match patterns. Three kinds of module can be
written today:

- for **X (`twitter`)** or **Telegram (`telegram`)**, whose links this
  repository can read;
- for **a network without a number**: `platform: 'new:<id>'` (`npm run
  new-module` writes it). The module is written, tested, reviewed and merged
  now, and goes into the extension when the network has its number
  ([how](doc/SITE-MODULES.md#a-network-that-has-no-number-yet));
- for **entities** (Wikidata items, `wd:Q…`), on a site whose pages have their
  own link to the item.

`nostr`, `poker` and `localbusiness` have a number too, and their links cannot
be read here yet: a module for them cannot be tested, so say in an issue that
you want to write one. The same for a network that runs on many hosts
(Mastodon): one module covers one site.

## One site per pull request

A pull request adds or changes one module, with its saved pages and tests,
and its line in `src/modules/index.ts`. Changes to `sdk/` change the
extension's interface, and changes to `scripts/`, `harness/`, the other tests
or the package files change the checks: discuss them in an issue first, and
send them on their own, without a module.

## The rules of a module

- It **never signs, never fetches, never reads storage or cookies**, never
  changes the page, never sets timers or listeners, never uses extension
  APIs, never reads text or form fields. It only reads the part of the page
  that identifies an item. `npm run lint` accepts a short list of names
  ([What a module can use](doc/SITE-MODULES.md#what-a-module-can-use)) and
  says what to do instead of anything else; a site that needs one more name
  is discussed in its issue first.
- It **points at elements** and says nothing else: the item's own link, its
  author's, the place of the button. The extension reads what the vote is on
  from the address of the link, never from text. A post id is a number of at
  most 8 bytes. When a name in the address can change hands and the page gives
  a permanent id, the module points at that one too (`idElement`).
- **Saved pages and tests are required**: `test/fixtures/<id>/*.html`, each
  with its `.expected.json`, and `test/<id>.test.ts`. Cover the signed-in
  and signed-out markups when they differ, and pages where nothing is to be
  voted on (login, errors). See [test/fixtures/README.md](test/fixtures/README.md)
  for how to save a page: your own capture, from your own browser, signed out
  where possible, never a page saved by someone else or taken from another
  project; reduced to what the module reads, real people's names, handles, ids, texts,
  counts and dates replaced by examples, no cookie, token or session data. The
  tests refuse a page that still holds scripts, styles or other attributes.
- It is **written in a few forms**: imports, types, functions, constants
  written out, and the module's object
  ([How a module is written](doc/SITE-MODULES.md#how-a-module-is-written)).
- Imports: `'lotus-site-sdk'` and files of `src/modules` only. Nothing of
  the Lotus wallet (`@wallet/…`, `@shared/…`) is available here, and a
  module never needs it.

## Security

What keeps a module from doing harm is in [SECURITY.md](SECURITY.md):
every module pull request is reviewed by a maintainer before the merge,
the extension builds only a pinned, hashed commit of this repository, and
the extension works out and checks every target itself. The lint is a filter
and the tests are examples: the review decides.

To report a vulnerability, follow [SECURITY.md](SECURITY.md#reporting-a-vulnerability):
not in a public issue or pull request.

## Reviewing a pull request

A pull request is somebody else's code. Where it runs:

| Command | Runs the module's code? |
|---|---|
| `npm test`, `npm run check` | **Yes, in Node**, with everything your account can do: the tests load the modules |
| `npm run dev:extension` | Not on your machine: it lints the module, reads its fields from its text and builds a script of it. That runs in the browser page |
| `npm run playground` | Not on your machine: it lints the modules and builds a script of them. The playground page runs it in the browser |
| `npm run lint`, `npm run typecheck` | No: they read it |
| `npm ci` | It installs what the pull request's `package-lock.json` names |

So reviewers leave a pull request's tests to **GitHub's runners** (CI does
it), or run them in a container
([how](SECURITY.md#reviewing-a-pull-request)), never straight on their own
machine. A pull request can also change the scripts themselves. To try a
module in the browser, stay on `main`, take the one file, read it, and build
that:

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
or a `*` host, never the sites of everybody on a shared host). No new
permission (of any kind) without a discussion in the issue first.

## Words users see

The one text of a module that a user sees is its `label`, in the settings.
Write it in **English**, or as the site writes its own name. The extension is
in English, French, German, Spanish, Italian, Russian, Chinese, Filipino,
Tagalog, Cebuano and Bahasa Indonesia: the maintainers add the other ten
languages before a release.

## Checks

```sh
npm ci
npm run check          # lint, typecheck, tests, playground build
npm run test:browser   # the developer extension in Chrome and Firefox, on saved pages
```

CI runs the same on every pull request. Look at your saved pages in the
playground too (`npm run playground`), and at your module on the live site
(`npm run dev:extension`): add a screenshot of it to the pull request.

## After the merge

Before a commit of this repository goes into the extension, the maintainers
run `npm run lint -- --release`. It names each module that stays out of the
extension because its network has no number: without one, no vote can be
written.

The maintainers review the module in the extension, add what the extension
needs for the site (content script, host permissions, settings switch and
its words), pin the merged commit in the extension's build, and ship it in
an extension release. For a module written outside the project, the pin and
the release wait for the safety work named in the next section.

## What a contributor cannot do yet

**Have a module written outside the project in a released extension
today.** Such a module is reviewed and merged here; it is built into a
released extension only once the safety work for modules written outside
the project is finished. It comes with a later Lotus release.

**Get real votes on a network that has no number.** A module with
`platform: 'new:<id>'` is checked, reviewed and merged like any other, and the
extension leaves it out until the network has its definition and its number
and a released Lotus node knows it.

**Put a button on these:**

- `nostr`, `poker` and `localbusiness`: their links cannot be read here yet;
- a whole network that runs on many hosts (Mastodon): a module covers one site,
  and `https://*.<site>/*` is for the sites of a short list (`SUBDOMAINS` in
  `harness/description.mjs`), which a maintainer keeps;
- an item whose page has no link to it, or whose link has a user name or a
  port, or a percent sign in its path (`/%E3%83%96/42`);
- an item whose id is only in the text of the page, in a script or in an
  attribute the lint refuses. `jsonAttribute` reads the texts and whole
  numbers at the top level of a `data-…` attribute that holds JSON, nothing
  deeper.

When your site needs one of these, say so in its issue.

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
MIT license of this repository ([LICENSE](LICENSE)). New source files start
with the line `// SPDX-License-Identifier: MIT`. The words and the markup of a
site in a saved page stay the site's: a saved page is a short example for the
tests ([test/fixtures/README.md](test/fixtures/README.md#licence)).
