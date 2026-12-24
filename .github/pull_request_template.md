<!-- One site per pull request. English only for any text a user sees: the maintainers add the other languages. -->

## Site

<!-- The site, the items a vote can be on (posts, profiles, listings, sellers, entities) and the issue this answers ("Closes #…"). -->

## Ids

<!-- How each id comes from an address: an example address and the target it gives. -->

## Checklist

- [ ] One site only; the module is in `src/modules/<id>.ts` and listed in `src/modules/index.ts`.
- [ ] The module only reads the page: no network, storage, cookies, timers, events, page changes, extension APIs (`npm run lint` passes).
- [ ] Ids come from addresses or the page's own links, never from text.
- [ ] Saved pages in `test/fixtures/<id>/` (signed out where the site allows it), each with its `.expected.json`. I saved them myself, from my own browser; they are reduced to what the module reads; real people's names, handles, ids, texts, counts and dates are replaced by examples; no cookie, token or session data.
- [ ] `test/<id>.test.ts` covers the site's cases (signed in and out markups, pages with nothing to vote on).
- [ ] `matches` and `origins` are as narrow as the site allows; no other permission is needed (or the issue discusses it).
- [ ] `npm run check` passes locally.
- [ ] Every commit carries a `Signed-off-by:` line (`git commit -s`, see CONTRIBUTING.md).
