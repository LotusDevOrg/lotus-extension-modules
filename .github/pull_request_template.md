<!-- One site per pull request. English only for any text a user sees: the maintainers add the other languages. -->

## Site

<!-- The site, the items a vote can be on (posts, profiles, listings, sellers, entities) and the issue this answers ("Closes #…"). -->

## Links

<!-- Which link of the page is each item's own (and its author's), an example address of each, and what tells it from the links to other items (quotes, mentions, the text). -->

## Checklist

- [ ] One site only, and nothing of `scripts/`, `harness/`, the package files or the other tests; the module is in `src/modules/<id>.ts` and listed in `src/modules/index.ts`.
- [ ] A network that has no number yet is written `platform: 'new:<id>'`; `sdk/index.ts` is unchanged.
- [ ] The module only reads the page: no network, storage, cookies, timers, events, page changes, extension APIs (`npm run lint` passes).
- [ ] `link` is the item's own link on every saved page, never a quoted post's, a mention or a link of the text; `authorLink` is returned where the item shows its author.
- [ ] Saved pages in `test/fixtures/<id>/` (signed out where the site allows it), each with its `.expected.json`; one holds an item with a link to another item before its own link. I saved them myself, from my own browser; they are reduced to what the module reads; real people's names, handles, ids, texts, counts and dates replaced by examples; no cookie, token or session data.
- [ ] `test/<id>.test.ts` covers the site's cases (signed in and out markups, pages with nothing to vote on).
- [ ] `matches` and `origins` are as narrow as the site allows; no other permission is needed (or the issue discusses it).
- [ ] `npm run check` passes locally.
- [ ] Every commit carries a `Signed-off-by:` line (`git commit -s`, see CONTRIBUTING.md).
