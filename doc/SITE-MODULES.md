# Site modules

A site module teaches the Lotus browser extension one web site: where the
things a RANK vote can be on are (posts, profiles; later listings, sellers,
shops), what their stable ids are, and where a small button fits.
Everything else is the extension's and the same on every site: the button
and its score, the one-click vote, the wallet, the checks, the signing.

The interface is `sdk/index.ts`, imported by modules as `'lotus-site-sdk'`:

```ts
interface SiteModule {
    id: string;              // 'twitter': settings key, message field
    label: string;           // 'X (Twitter)': shown in the settings
    platform: RankPlatform | 'entity'; // the RANK platform the votes are written with
    origins: string[];       // ['https://x.com']: checked by the background on every message
    matches: string[];       // manifest match patterns ('https://x.com/*')
    scan(root: ParentNode, url: URL): Found[];
    itemSelector?: string;   // optional: the elements that are items (posts)
    scanItem?(el: Element, url: URL): Found | null;  // with itemSelector: one item
    scanPage?(doc: Document, url: URL): Found[];     // with itemSelector: page-level items (a profile header)
}

interface Found {
    kind: 'post' | 'profile' | 'entity';
    target: { platform; profile: string; post?: string } | { platform: 'entity'; key: string };
    entity?: { platform: 'entity'; key: string }; // the entity the item is about, when known
    anchor: Element;                       // where the button goes...
    place: 'append' | 'after' | 'prepend'; // ...in or next to it
    container: Element;                    // the whole item (no button twice)
    label: string;                         // shown in the confirmation
}
```

The Lotus extension builds the modules of this repository against its own
definitions of these types, and its tests check that they are the same as
`sdk/`.

## Rules for a module

- **Pure reading.** `scan` reads the DOM and returns targets. It never
  fetches, never stores, never reads cookies or storage, never clicks, never
  changes the page, never sets a timer or a listener. It reads only what
  identifies an item (its own link, a header element). `npm run lint` and
  the contract test (`test/contract.test.ts`) check this.
- **Never signs.** Nothing in a module knows about keys, wallets or
  transactions; the extension signs, after its own checks and the user's
  click.
- **Fail closed.** When the markup does not tell which item an element is
  (two authors, two posts, a date link out of its author's row), find
  nothing there. A missing button is a known limit; a button for another
  item than the one shown is a bug. The X module's rule is in
  SECURITY.md: signed out, X gets buttons only on a post's own page.
- **Stable ids from addresses, not text.** X: the handle and the number of
  `/<handle>/status/<number>` of the post's own link. A display name or a
  text is never an id.
- **Fallbacks.** Selectors from the most specific to the most general;
  signed-in and signed-out markups; a place for the button even without the
  site's actions bar.
- **Saved pages and tests.** Saved pages in `test/fixtures/<id>/` with
  their `.expected.json` (`test/fixtures/README.md`), and a test file
  `test/<id>.test.ts` for the site's own cases.
- **The RANK platform must exist in the node.** The platforms the Lotus
  node knows today: twitter 1, nostr 2, telegram 3, poker 4,
  localbusiness 5 (`RANK_PLATFORMS` in the SDK). A new site needs a new
  platform byte in the node (with its decoding and indexing) before real
  votes on it can start; until then a site can vote on entities. The module
  can be written before that: add the network's id to `RANK_PLATFORMS` in
  your branch, and a maintainer assigns the number in the issue. A post id is
  8 bytes (a number) in a plain RANK vote: a site whose item ids are not
  numbers votes on profiles only, or on entities.

## Adding a module

In this repository:

1. `src/modules/<id>.ts` implementing `SiteModule`, added to
   `src/modules/index.ts`. Imports: `'lotus-site-sdk'` and files of
   `src/modules` only.
2. Saved pages in `test/fixtures/<id>/`, each with its `.expected.json`.
3. `test/<id>.test.ts`.
4. `npm run check`, and a look at the playground (`npm run playground`,
   then open `dist/playground/index.html`).

In the extension (the maintainers, after review): the content-script entry
for the module's `matches`, the manifest's host permissions (they grow by
exactly the module's `matches`), the on/off switch in the settings with its
words in every language of the extension, and the module's commit pinned in
the extension's build.

## Incremental scanning

On busy pages the extension's content runtime does not scan the whole page
on every change. With `itemSelector` and `scanItem`, it looks only at the
items (elements matching `itemSelector`) that a change added, and calls
`scanPage` for page-level items when the address changes. Both ways must
find the same targets as `scan` of the whole page: the contract test checks
it on every saved page.

## Marketplaces

A listing maps to `{profile: <seller id>, post: <listing number>}` when the
site's ids are numbers; the label says "listing" (`kind` may grow
`'listing' | 'seller'`, with the confirmation words to match).

## Entities ("Rank Everything")

A vote can also be on an **entity**: a person, an organisation, a work, a
product or a web site. A module returns `{platform: 'entity', key}`, as a
`kind: 'entity'` item or attached to a post or profile (`Found.entity`).
The key comes from the page address or the page's own links, never from
text:

- `dns:<host>`: a web site (lower case, without a leading `www.`);
- `wd:Q…`: a Wikidata item; on a Wikipedia article,
  `keyFromWikipedia(document)` (SDK) reads the page's own Wikidata link and
  never a link written in the article;
- GTIN / ISBN keys later.

The extension checks every key again before it signs a vote.
