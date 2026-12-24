# Saved pages

One directory per module, named by the module's `id`:
`test/fixtures/<id>/<page>.html`, each with `<page>.expected.json` beside it.

Each page carries the address it is of:

```html
<meta name="lotus-fixture-url" content="https://x.com/home">
```

`<page>.expected.json` lists, in order, what the module finds on the page:

```json
{
  "found": [
    { "kind": "post", "key": "twitter/example_lotus/1860000000000000001", "place": "append", "anchor": "div[role=\"group\"]" }
  ]
}
```

`key` is `<platform>/<profile>[/<post>]` or `entity/<key>`; `anchor` is a
selector the anchor element must match. `LOTUS_UPDATE_EXPECTED=1 npm test`
writes these files from what the modules find now: read the diff before
committing it. A page where nothing is to be voted on (a login page) has
`"found": []`.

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
   stay; empty wrappers may go.
3. Replace everything that could identify a real person or account with
   examples, everywhere it appears (links, attributes, titles, text):
   names, handles, numeric ids (keep their shape: the same number of
   digits), avatars, post texts, counts (posts, followers, views), dates
   and times. Replace text in your browser's language that the site wrote
   for you with its English form.
4. Add the `lotus-fixture-url` meta, then write the `.expected.json` and look
   at the page in the playground (`npm run playground`).
