# Site modules

A site module teaches the Lotus browser extension one web site: where the
things a RANK vote can be on are (posts, profiles; later listings, sellers,
shops), which link of the page is each one's own, and where a small button
fits. A module points at elements of the page and says nothing else. What a
vote is on is read by the extension, from the address of the link.
Everything else is the extension's too, and the same on every site: the
button and its score, the one-click vote, the words, the wallet, the
checks, the signing.

The interface is `sdk/index.ts`, imported by modules as `'lotus-site-sdk'`
(version 2, `SDK_VERSION`; a module written for version 1:
[MIGRATE-1-TO-2.md](MIGRATE-1-TO-2.md)):

```ts
interface SiteModule {
    sdk: 2;                  // SDK_VERSION: the version the module is written for
    id: string;              // 'twitter': settings key, message field
    label: string;           // 'X (Twitter)': shown in the settings
    platform: RankPlatform | 'entity' | NewNetwork; // the RANK platform the votes are written with, or 'new:<id>'
    origins: readonly string[]; // ['https://x.com']: checked by the background on every message
    matches: readonly string[]; // manifest match patterns ('https://x.com/*')
    scan(page: Page, url: URL): Found[];
    itemSelector?: string;   // optional: the elements that are items (posts)
    scanItem?(el: PageElement, url: URL, page: Page): Found | null;  // with itemSelector: one item
    scanPage?(page: Page, url: URL): Found[];                        // with itemSelector: page-level items (a profile header)
}

interface Found {
    kind: 'post' | 'profile' | 'entity';
    link: PageElement;                     // the item's own link, an <a href> inside container
    authorLink?: PageElement;              // the link of its author, inside the same container
    idElement?: PageElement;               // only for a site whose links do not hold the number (below)
    anchor: PageElement;                   // where the button goes...
    place: 'append' | 'after' | 'prepend'; // ...in or next to it
    container: PageElement;                // the whole item (no button twice)
}
```

`id`, `label`, `platform`, `origins` and `matches` are written as plain
strings and lists of plain strings, in one exported constant per file: the
developer extension reads them from the text of the file, without running it.

`Page` and `PageElement` are the page as a module sees it: elements to find
(`querySelector`…), to compare (`===`) and to ask for their addresses and
ids (`getAttribute`). They have no text, no form value, no event, and
nothing that changes the page.

The Lotus extension builds the modules of this repository against its own
definitions of these types, and its tests check that they are the same as
`sdk/`.

### What the extension does with an item

1. `link` must be an `<a href>` inside `container`, and its address the
   address of an item of the module's platform. The extension reads the
   target from it, with the rules of the network. Any doubt: no button.
2. **The author.** On X, `/<anyone>/status/<number>` opens the post of that
   number whatever the name says, so the link alone does not prove whose post
   it is. When `authorLink` is in the same `container` and names the same
   profile, the author was read from the page. When it names another one, or
   is not the link of a profile, there is no button. Without it the author is
   only "as the link writes it", and the vote always asks the user first. Return
   the author's link whenever the item shows one.
3. **`idElement`**, for Telegram: a public message's link is
   `t.me/<name>/<n>`, and a name can change hands, so votes hold the
   channel's number. The pages give it in the attribute `data-view` of each
   message. Point at the message the vote is on: the number counts only from
   there, never from another message, not even of the same channel, and only on
   the network's own pages. Without the attribute there is no button. Which
   attribute is read, and how, belongs to the network's definition, not to the
   module.
   `jsonAttribute(el, 'data-view')` (SDK) reads such an attribute when a
   module has to see whether it is there. Call it as written here: it is
   not renamed, kept in an object or passed to a function.

## Rules for a module

- **Pure reading.** `scan` reads the page and returns elements. It never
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
- **The item's own link, not any link to it.** A quoted post, a mention or
  an address written in the text is a link to something else: a module that
  returns it makes the user vote on another item than the one shown. This is
  the first thing a reviewer looks at. A fallback for `link` must leave out the
  text too: `el.querySelector('a.date') ?? el.querySelector('a[href*="/entry-"]')`
  takes a link of the text on the day the class `date` is gone. Return nothing
  there instead.
- **A page without a link to its own item gives no button.** A post's own page
  may name the post only in its address, and hold no `<a href>` to it. The
  address of the page is not an element, and a module cannot return it. Look
  for what the site puts there all the same: the date, the title, "share",
  "copy link", a tab of the item. When there is none, find nothing on that
  page: the item gets its button in the lists that link to it. Say so in your
  issue, with the address of such a page.
- **One item, one place.** Each item has its own `anchor`, and its own
  `container`: the smallest element that holds it and no other item of its
  kind. An item that is inside another one (a reply, a quoted post) keeps its
  links: the outer item returns none of them. On a network without a number,
  `link` and `authorLink` are on the hosts of `matches`. The checks find the
  plain cases: items that share a place or a container, a button beside the
  link of another post, an `authorLink` that is the link of a post. They
  compare elements and addresses, and do not know which post a reader sees
  around the button. Look at every item in the playground; the reviewer does
  the same.
- **Put the button inside the item it is for.** Next to another post's link
  there is no button: `anchor` holds no link of another post, also when it holds
  `link` itself, and neither does the largest element around it that does not
  hold `link`. When a quoted post is in that part, or a link to another post in
  the text, take a place nearer to the item's own link. A link of the network's
  own site that names no item counts as another post when a part of its path is
  a number (`x.com/i/web/status/2`, and `x.com/hashtag/2026` too).
  `place: 'after'` with `container` itself as the anchor puts the button outside
  the item: there is none. When the whole item is one `<a>`, take the element
  around it as `container` if it holds no other item, or an anchor inside the
  `<a>`. `test/button-places.json` has examples.
- **Give the whole item as `container`.** A module that gives a part of it hides
  the item's other links, and is refused in review: no check sees it.
- **Fallbacks.** For the place of the button, selectors from the most specific
  to the most general, and a place even without the site's actions bar; for
  the links, only selectors that each leave out the text and quotes.
  Signed-in and signed-out markups.
- **Narrow `matches`.** The hosts the site itself is on, `https` only:
  `https://skylog.example/*`, one pattern for each host. `https://*.…` asks for
  every host of a site, and is only for the sites of a short list
  (`SUBDOMAINS` in `harness/description.mjs`: wikipedia.org, which has one host
  for each language). When your site has one for each user or language, say in
  your issue which hosts there are and who can have one; a maintainer adds it to
  the list in a change of its own. Never every site of a shared address
  (`https://*.github.io/*`). A network that runs on many hosts (Mastodon,
  for one) cannot be covered by one module today: write it for one host, and
  say in your issue which.
- **Saved pages and tests.** Saved pages in `test/fixtures/<id>/` with
  their `.expected.json` (`test/fixtures/README.md`), and a test file
  `test/<id>.test.ts` for the site's own cases.
- **The platform**: `twitter` or `telegram`, the networks with a number whose
  links this repository can read today; `entity` for Wikidata items (below);
  or `new:<id>` for a network without a number (next section). `nostr`,
  `poker` and `localbusiness` have a number, and their links cannot be read
  here yet: say in an issue that you want to write the module. A post id is
  8 bytes (a number) in a plain RANK vote: say in the issue what the ids of
  the site look like when they are not numbers.

## A network that has no number yet

A vote names its network by a number, and most networks have none yet. Write
your module all the same, with `new:` and an id for the network:

```ts
platform: 'new:skylog',
```

- The id is made of a-z, 0-9 and hyphens, 2 to 32 characters. It is not the
  id of a network that works already, and does not look like one. A network
  whose number is reserved is written the same way: `new:youtube`,
  `new:facebook`.
- `npm run check` treats the module like any other, and it is reviewed and
  merged like any other. As nobody can vote there yet, the extension has no
  target to read: the `.expected.json` of a page holds the addresses your
  module points at (`link`, `authorLink`) and the ids of its `idElement`
  ([test/fixtures/README.md](../test/fixtures/README.md)). They are your work,
  and they stay right when the network gets its number.
- `sdk/index.ts` stays as it is: a pull request does not add to
  `RANK_PLATFORMS`.
- **The extension leaves the module out until votes can work.** The network
  needs its definition (which addresses are posts, how their ids are formed)
  and its number. The definition is a data file in
  [lotus-networks](https://github.com/LotusDevOrg/lotus-networks), which you
  can write too; the maintainers give the number, and change the line to
  `platform: 'skylog'`. Say in your issue what the addresses look like.
  `npm run lint -- --release` is the check for what goes into the extension: it
  names each module that stays out ("skylog: no network number yet, not in this
  build").
- Other modules do not import from such a module: put what both need in a
  file of its own.

## How a module is written

The lint knows a few forms and refuses the rest, so that a reviewer sees at
once what a file holds. **Outside functions** a file of `src/modules/` has
only these:

| Form | Example |
|---|---|
| Imports by name | `import { SDK_VERSION, type Found } from 'lotus-site-sdk';` |
| Types | `interface Own { postId: string }` |
| Functions | `function postOf(el: PageElement) { … }`, `const postOf = (el: PageElement) => …;` |
| Constants written out: a text, a number, `true`, `false`, a regular expression without `g` or `y` | `const POST = /^\/post\/[0-9]+$/;` |
| Lists and objects of those, with `as const` and without a type | `const SEL = { post: 'article', date: 'a.date[href]' } as const;` |
| The module | `export const example: SiteModule = { sdk: SDK_VERSION, id: 'example', … };` |

- **The module's object** has the fields of `SiteModule` and no other. `id`,
  `label`, `platform`, `origins` and `matches` are written there, between
  quotes: the extension reads them from the text of the file, without running
  it. `scan`, `scanItem` and `scanPage` are functions written there.
- **No `new`, `let`, `class` or `export default` outside functions**, and no
  type or `satisfies` on a constant: a module keeps nothing from one scan to
  the next. Make a `Set` or a `Map` in the function that uses it. To look a
  name up in a list: `NAMES.some((n) => n === name)`.
- **In a function**, a list, a `Set` or a `Map` is changed only where it was
  made: `const mine = [...given]; mine.push(link);` or `[...given].sort()`.
- The statements are `const`, `let`, `if`, `for … of`, `for`, `while`,
  `switch`, `try` and `return`.

## What a module can use

The lint (`npm run lint`) type-checks the module, accepts the names below on
the objects they are listed for, and refuses every other name of the browser
and of the language, with what to do instead. `add` is for a `Set`, not for
the classes of an element. Fields of your own objects are free as long as the
browser has no member of that name: `postId` and `handle` are fine, `value`
and `title` are not. Your own variables can have any name but those of the first
line.

| On | Names |
|---|---|
| Everywhere | `Array`, `Map`, `Set`, `Object`, `String`, `Number`, `URL`, `decodeURIComponent`, `undefined` |
| `Page`, `PageElement` | `querySelector`, `querySelectorAll`; an element also has `closest`, `matches`, `contains`, `getAttribute`, `hasAttribute`, `parentElement`, `nextElementSibling`, `previousElementSibling` |
| The attributes to read | `href`, `id`, `class`, `role`, `rel`, `lang`, `tabindex`, `data-*`, written between quotes: `link.getAttribute('href')`; not the `data-*` whose name speaks of a token, a key, a code, an e-mail… |
| An address (`new URL(…)`) | `href`, `protocol`, `hostname`, `origin`, `pathname`, `search`, `searchParams`, `hash`; its parameters: `get`, `getAll`, `has` |
| Lists | `length`, `at`, `concat`, `entries`, `every`, `filter`, `find`, `findIndex`, `flat`, `flatMap`, `forEach`, `includes`, `indexOf`, `join`, `keys`, `lastIndexOf`, `map`, `pop`, `push`, `reduce`, `reverse`, `slice`, `some`, `sort`, `values`; `from`, `isArray` |
| Maps, sets | `size`, `add`, `delete`, `entries`, `forEach`, `get`, `has`, `keys`, `set`, `values` |
| Texts, regular expressions | `length`, `at`, `charCodeAt`, `endsWith`, `includes`, `indexOf`, `lastIndexOf`, `match`, `padStart`, `replace`, `search`, `slice`, `split`, `startsWith`, `toLowerCase`, `toUpperCase`, `trim`; `exec`, `test`, `groups`, `index` |
| Objects, numbers | `entries`, `keys`, `values`; `isInteger`, `isSafeInteger` |

Also refused, because the lint could not tell what the code does: a computed
member (`a[name]`), `any`, `x as Type` (`as const` is fine), `x is Type`,
a member set after its object is made (`found.link = …`), a copy of the page
or of an element (`{ ...page }`), hidden characters, comments for the compiler
or the bundler (`@ts-ignore`, `@__PURE__`), and any file of `src/` that is not
a plain `.ts` file. Anywhere in a file, comments and texts included: `<!--` and
`-->`, which a browser can read as the start of a comment (write `n-- > 0`),
and a line that ends with a carriage return alone. A line is at most 200
columns wide.

**Letters.** Code is written with the letters, digits and signs of an English
keyboard: letters of another alphabet can look the same. That holds for names
and for every text between quotes, selector and regular expression. A site
whose addresses or classes have other letters: write them as `\u…`
(`'\u6295\u7a3f'`), and say in a comment what they are. The one exception is the
module's `label`, which people read: write it as it is (`'ニコニコ動画'`,
`'note（ノート）'`, `'カクヨム・小説'`, `'Café'`), 40 characters at most, one
alphabet in each word. Latin letters may be followed by Japanese, Chinese or
Korean ones, or the reverse (`'LINEマンガ'`), with a space when the two that
meet look alike (`'LINE トーク'`: ト can be taken for a T). The brackets `（）` and the dot `・` are for a label with
Japanese in it; other wide letters and signs have a plain form (`！` is `!`).

**Selectors** are texts the lint can read: between quotes where they are used,
or in a constant (`const SEL = { … } as const`), not through a parameter:
`find(el, 'a.date')` with `el.querySelector(s)` in it is refused. Write
`el.querySelector('a.date')` where you need it, or return the element from a
function that holds its own selector. They may name the attributes
above and a few that say what an element is (`type`, `datetime`, `aria-current`…),
never `[value]`, `[title]`, `[aria-label]` or `:checked`: a selector that asks
about the words of the page reads them. One line, names, `#id`, `.class`,
`[attribute="text"]`, `:not()`, `:is()`, `:where()`, `:has()` (not one inside
another) and the places (`:first-child`, `:nth-child(2n+1)`…): an escape (`\`),
a comment or a character that is not seen is refused.

| You need | Do this |
|---|---|
| To compare two posts, or a post and the page's address | Take the id from the link: `link.getAttribute('href')`, then `new URL(…)` or a regular expression |
| The name, the text, a form field | Never: a module does not read what people write |
| To set a field later | Build the object in one go: `{ ...a, postId }` |
| To wait for the page | Nothing: the extension calls the module again when the page changes |
| To see what is found | The playground (`npm run playground`) or a test |

A site that cannot be read with these names: say in its issue which name is
missing and why. A maintainer adds it to `scripts/allowed.mjs`, which says
what to check first.

## Adding a module

One example, from the first file to the check: Skylog, a made-up network
without a number. Its module is in
[MIGRATE-1-TO-2.md](MIGRATE-1-TO-2.md#after).

`npm run new-module -- <name>` writes the files of steps 1 to 4 for a made-up
page, and [docs/first-module.md](../docs/first-module.md) goes through them on
a real site. By hand:

1. **The module**: `src/modules/<id>.ts`, one module per file, added to the
   list in `src/modules/index.ts`. Imports: `'lotus-site-sdk'` and files of
   `src/modules` only; files that are no module may be in a folder there.
2. **Saved pages**: `test/fixtures/<id>/<page>.html`, reduced to what the
   module reads ([how](../test/fixtures/README.md#saving-a-page)). A page with
   items, a page of one item, a profile, and a page where nothing can be voted
   on. One of them has an item with a link to another item before its own link,
   as the first article here. `test/fixtures/skylog/home.html`:

   ```html
   <!doctype html>
   <html lang="en"><head><meta charset="utf-8"><title>Skylog</title>
   <meta name="lotus-fixture-url" content="https://skylog.example/home"></head>
   <body><main>
   <article>
     <a class="author" href="/yuki">Yuki</a>
     <p>An example post. <a href="/ren/entry-7.html">Another post</a></p>
     <a class="date" href="/yuki/entry-42.html">1 h</a>
   </article>
   <article><a class="author" href="/ren">Ren</a><p>A draft, without its link.</p></article>
   </main></body></html>
   ```

3. **The site's own cases**: `test/<id>.test.ts`. `readPage(module, doc, url)`
   (`harness/check.ts`) gives the items of a page as the extension takes them,
   and throws when the module did something wrong; `loadFixture(file)`
   (`harness/fixtures.ts`) reads a saved page. `test/skylog.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';
   import path from 'node:path';
   import { skylog } from '../src/modules/skylog';
   import { readPage } from '../harness/check';
   import { FIXTURES, loadFixture } from '../harness/fixtures';

   describe('Skylog', () => {
       it('a post, by its date link, with its author', () => {
           const { doc, url } = loadFixture(path.join(FIXTURES, 'skylog', 'home.html'));
           const items = readPage(skylog, doc, url);
           expect(items.map((i) => i.link)).toEqual(['https://skylog.example/yuki/entry-42.html']);
           expect(items.map((i) => i.authorLink)).toEqual(['https://skylog.example/yuki']);
       });

       it('a post that is only linked in a text is not an item', () => {
           const page = '<article><p><a href="/ren/entry-7.html">Another post</a></p></article>';
           const doc = new DOMParser().parseFromString(page, 'text/html');
           expect(readPage(skylog, doc, new URL('https://skylog.example/home'))).toEqual([]);
       });
   });
   ```

4. **What is found on each page**: `LOTUS_UPDATE_EXPECTED=1 npm test` writes
   an `.expected.json` beside each saved page. Read every line of it: is that
   the item a reader sees there, and its author? The same example:
   [After](MIGRATE-1-TO-2.md#after).
5. **`npm run check`**: the lint, the types, the tests and the playground.
   `test/contract.test.ts` runs every module on all its saved pages, so your
   module needs no line in it, nor in any other test than its own:
   `npx vitest run test/contract.test.ts -t skylog` runs yours alone.
6. A look at the playground: `npm run playground`, then open
   `dist/playground/index.html`.
7. `npm run dev:extension -- --module <id>`: the module in the real buttons, on
   the live site, with simulated votes.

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
find the same items as `scan` of the whole page, each with the same links, the
same place for its button and the same container: the contract test checks it
on every saved page. The `container` of what `scanItem` finds is the element it
was asked about, or inside it: otherwise there is no button.

## Marketplaces

A listing will be `{ profile: <seller id>, post: <listing number> }` when the
site's ids are numbers: the module points at the listing's link and at the
seller's (`kind` may grow `'listing' | 'seller'`, with the confirmation words
to match).

## Entities ("Rank Everything")

A vote can also be on what a Wikidata item is about: a person, an
organisation, a work, a place. A module of platform `'entity'` points at the
page's **own** link to its Wikidata item (`kind: 'entity'`); on a Wikipedia
article, the "Wikidata item" entry of the page tools, never a link written in
the article. The extension reads the key (`wd:Q…`) from that link's address,
and checks it again before it signs a vote.

The address of the page itself never gives such a key, and a link to a post
never becomes a vote on its whole web site: voting on a web site is a choice
of its own in the extension, not something a module offers.
