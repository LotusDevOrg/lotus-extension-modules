# Saved pages

One directory per module, named by the module's `id`:
`test/fixtures/<id>/<page>.html`, each with `<page>.expected.json` beside it.

Each page carries the address it is of:

```html
<meta name="lotus-fixture-url" content="https://x.com/home">
```

`<page>.expected.json` lists, in order, what a vote on each item of the page
is on:

```json
{
  "found": [
    {
      "kind": "post",
      "profile": "example_lotus",
      "post": "1860000000000000001",
      "claimed": ["profile"],
      "author": "read_from_page",
      "button": { "place": "append", "anchor": "div[role=\"group\"]" }
    }
  ]
}
```

- `kind`, `profile`, `post`: what the extension reads from the address of the
  item's link (an entity's `profile` is its key, `wd:Q243`).
- `claimed`: the parts of that address the site itself does not check. X opens
  a post by its number, whatever the name in the address: `["profile"]`.
- `author`, only when the author is claimed: `read_from_page` (the author's own
  link, in the item, names the same one) or `as_written` (only the item's link
  says so).
- `button`: the place, and a selector the anchor must match.

On a network that has no number yet (`platform: 'new:<id>'`) nobody can vote,
so there is no target. The file then holds what the module points at:

```json
{
  "found": [
    {
      "kind": "post",
      "link": "https://skylog.example/yuki/entry-42.html",
      "authorLink": "https://skylog.example/yuki",
      "idElement": { "data-entry": "7001" },
      "button": { "place": "after", "anchor": "a" }
    }
  ]
}
```

- `link`, `authorLink`: the addresses of the links the module returned.
- `idElement`, when it returned one: the `id` and `data-*` attributes of that
  element that a module can read.

When the network has its number, `LOTUS_UPDATE_EXPECTED=1 npm test` writes the
targets in their place.

Lotus Desktop's modules read the same pages: everything but `button` is the
same for both.

`LOTUS_UPDATE_EXPECTED=1 npm test` writes these files from what the modules
find now: read the diff before committing it. A page where nothing is to be
voted on (a login page) has `"found": []`.

## The pages here

Every account, handle, name and post in the saved X pages is invented; any
likeness to a real account is accidental (nobody can know that a short
handle is free). What stays real is X's own interface text in the four
pages saved from x.com, and the subject of the Wikipedia page: a public
monument, with its public Wikidata number.

- `twitter/signed-out-login.html`, `signed-out-missing-profile.html`,
  `signed-out-post.html`, `signed-out-profile.html`: x.com saved signed out
  (2026-11), then reduced to the elements and attributes the module reads
  (no styles, scripts, image addresses or other attributes), with the names,
  handles, numeric ids, texts, counts and dates replaced by examples
  (`Example_User`, `1870000000000000001`…, "An example post.").
- the other `twitter/signed-out-*.html`, `spoof-*.html` and
  `status-page-*.html`: written by hand after X's markup, one or more cases each
  (the comments in the page say which).
- `twitter/signed-in-*.html`: written by hand after X's signed-in markup
  (data-testid attributes).
- `wikipedia/article.html`: written by hand after MediaWiki's Vector 2022
  markup (the title, the page tools' "Wikidata item" entry).

## Saving a page

A saved page is your own capture, reduced and anonymised:

1. Save the page yourself, from your own browser. Open it signed out when
   the site allows it (the markup most users see, and no account data in
   it). Do not copy a page that someone else saved.
2. Reduce it to what the module reads. Remove `<script>`, `<style>`,
   `<svg>`, `<link>`, `<noscript>`, images' addresses, media, inline JSON
   state, and every attribute the module does not read (classes, styles,
   `aria-*`, `data-*` the module ignores, cookies or tokens in attributes,
   tracking ids). The elements that carry something and their nesting
   stay; empty wrappers may go. `npm test` names what is left to take out
   (`test/fixtures.test.ts`).
3. Replace everything that could identify a real person or account with
   examples, everywhere it appears (links, attributes, titles, text):
   names, handles, numeric ids (keep their shape: the same number of
   digits), avatars, post texts, counts (posts, followers, views), dates
   and times (a `datetime` attribute gets the day 2026-01-01). Replace text in your browser's language that the site wrote
   for you with its English form.
4. Add the `lotus-fixture-url` meta, then write the `.expected.json` and look
   at the page in the playground (`npm run playground`).

## Licence

The code of this repository is under the MIT licence. The markup and the
interface words of a site in a saved page are that site's: these pages are
short examples of it, kept to test a module, and the licence of this
repository gives no right on them.
