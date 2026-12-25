# Your first module, from clone to a working button

You need Node.js 22.13 or newer, and Chrome or Firefox. Nothing else: no
wallet, no account, no access to anything private. Votes are **simulated**:
a click shows the vote that would be made, and nothing is signed or sent.

A module written for version 1 of the interface needs a few changes:
[From version 1 to version 2](../doc/MIGRATE-1-TO-2.md).

## 1. See real buttons

```sh
npm ci
npm run dev:extension -- --module wikipedia
```

It checks the modules first, which takes a few seconds, or a minute on a busy
machine. When it says "built", leave it running: it builds again at every
change. Then load it once:

- **Chrome:** open `chrome://extensions`, switch on **Developer mode**,
  choose **Load unpacked** and take the folder `dist/dev-extension/chrome`.
- **Firefox** (140 or newer): open `about:debugging#/runtime/this-firefox`,
  choose **Load Temporary Add-on** and take
  `dist/dev-extension/firefox/manifest.json`.

Open any Wikipedia article: the two Lotus buttons are next to its title.
Click one. The panel shows the network, the item, the exact target, its
link, the direction and the bytes of the vote. If you have the Lotus
extension too, switch it off meanwhile: both would draw buttons.

## 2. Start a module

Our example is the web page of a public Telegram channel, such as
<https://t.me/s/telegram>. Stop the first command (Ctrl+C), then:

```sh
npm run new-module -- telegram --site https://t.me
npm test
```

This writes a small module that works on a made-up page
(`test/fixtures/telegram/example.html`), its test, and a line in
`src/modules/index.ts`. The tests pass. Now make it real.

## 3. Find the link

A module never says what a vote is on. It points at **the item's own link**,
the `<a href>` that leads to it, and the extension reads the ids from that
address. A vote stays, so the ids must stay. Before any code, answer this
for your site, and put the answer with its link in your issue:

> Can the name in the address change, or be given to somebody else later?
> Where does the site say so?

- **No:** the address is enough. Ameba Blog, for example: an Ameba ID and
  the blog address with it
  [cannot be changed](https://helps.ameba.jp/faq/config/config/url_3.html),
  and an ID that was once registered
  [is never given out again](https://helps.ameba.jp/faq/entry/cancel/id_20.html).
  `https://ameblo.jp/<Ameba ID>/entry-<number>.html` gives both ids.
- **Yes:** look for a permanent number in the page's links or attributes.
  The module then also points at the element that holds it (`idElement`).
  If the page has none, say so in your issue before you write the module.

Then ask it of the **letter case**: is `/Name/` the same page as `/name/`?
Open a real address with the name in capitals, and put the answer in your
issue too:

- **The page is not found.** Then only one way of writing it is right, and
  your pattern accepts that one only. On Ameba Blog `/staff/` opens and
  `/STAFF/` does not: `[a-z0-9-]` in the pattern, no `i` at its end.
- **The same page opens.** Then accept both. The extension writes the id one
  way, so that the votes on one page are counted together. X handles are
  like this.

And find **the item's own link**. The scaffold looks for `a[href]:has(time)`,
a link with the date in it: that fits its made-up page, and few real ones.
On the site, right-click the title or the date of a post, **Inspect**, and
look for what only this link has: an attribute (`rel="bookmark"`), a class
with a meaning, never one that looks random (`_-HSDf-DE`). Try it in the
browser's console. The number must be the number of posts you see:

```js
document.querySelectorAll('a[rel="bookmark"]:not([aria-hidden])').length
```

Put it in place of `a[href]:has(time)`, and the element around one post in
place of `article`.

Telegram's answer to the first question is "yes". Look at the page's markup
(right-click a message, **Inspect**):

- The message: `data-post="telegram/441"`, and the date is its own link,
  `https://t.me/telegram/441`. Its number is 441.
- The channel: `telegram` is a name, and a name can pass to somebody else.
  Votes on Telegram use the channel's **number**. It is in `data-view`,
  which is base64url text: `{"c":-1005640892,"p":441,…}`. The extension
  reads it there; `jsonAttribute` of the SDK lets the module look too.
- One trap, seen only on the live page: Telegram removes `data-view` from a
  message as soon as it is on screen. The number counts only from the message
  the vote is on. Another message of the page may still have it, and is not
  asked: a wrong button is worse than a missing one. So **a message that
  Telegram has already shown may have no button**: those on screen when the
  page opens have none, and those you scroll to have got theirs before.

Replace `src/modules/telegram.ts` with:

```ts
// SPDX-License-Identifier: MIT
// Telegram: the messages of a public channel's page (https://t.me/s/<name>).
//
// A message's own link, https://t.me/<name>/<number>, names the channel by a
// name, and a name can change hands. Votes use the channel's number. The page
// keeps it in the data-view attribute of the message, where the extension
// reads it (idElement), and takes it away once the message is on screen. A
// message without it: no button.
import { SDK_VERSION, jsonAttribute, type Found, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';

const MESSAGE = '.tgme_widget_message[data-post]';
const OWN_LINK = 'a.tgme_widget_message_date[href]';

/** "<channel's name>/<message's number>" of a message, in lower case. */
function postOf(el: PageElement): { handle: string; postId: string } | null {
    const m = /^([a-z][a-z0-9_]{3,31})\/([1-9][0-9]{0,18})$/.exec((el.getAttribute('data-post') ?? '').toLowerCase());
    return m ? { handle: m[1], postId: m[2] } : null;
}

/** The message an element is, or null: the page, the message and its own link must name the same one. */
function messageOf(el: PageElement, url: URL): Found | null {
    const channel = /^\/s\/([A-Za-z0-9_]+)(?:\/|$)/.exec(url.pathname);
    const post = postOf(el);
    const link = el.querySelector(OWN_LINK);
    if (!channel || !post || !link || post.handle !== channel[1].toLowerCase()) return null;
    if ((link.getAttribute('href') ?? '').toLowerCase() !== `https://t.me/${post.handle}/${post.postId}`) return null;
    // The channel's number, still there and of this very message?
    if (jsonAttribute(el, 'data-view')?.get('p') !== post.postId) return null;
    return { kind: 'post', link, idElement: el, anchor: link, place: 'after', container: el };
}

export const telegram: SiteModule = {
    sdk: SDK_VERSION,
    id: 'telegram',
    label: 'Telegram (public channels)',
    platform: 'telegram',
    origins: ['https://t.me'],
    matches: ['https://t.me/s/*'],
    itemSelector: MESSAGE,

    scan(page: Page, url: URL): Found[] {
        return page.querySelectorAll(MESSAGE).map((el) => messageOf(el, url)).filter((f) => f !== null);
    },

    scanItem(el: PageElement, url: URL): Found | null {
        return messageOf(el, url);
    },
};
```

## 4. Save a page for the tests

A saved page keeps the module right when the site changes. Take a real one,
keep only the markup the module reads, and replace every name, number and
text by an example ([how](../test/fixtures/README.md)). Here is one: replace
`test/fixtures/telegram/example.html` with:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="lotus-fixture-url" content="https://t.me/s/example_channel">
<title>Example channel – Telegram</title>
</head>
<body>
<section class="tgme_channel_history js-message_history">
<!-- not seen yet: the page still carries its numbers -->
<div class="tgme_widget_message js-widget_message" data-post="example_channel/41" data-view="eyJjIjotMTIzNDU2Nzg5MCwicCI6NDEsInQiOjE3NjcyNjg4MDAsImgiOiIwMTIzNDU2Nzg5YWJjZGVmMDEifQ">
  <div class="tgme_widget_message_text">An example message, with a link to <a href="https://t.me/example_channel/7">another one</a>.</div>
  <span class="tgme_widget_message_meta"><a class="tgme_widget_message_date" href="https://t.me/example_channel/41"><time>12:00</time></a></span>
</div>
<!-- was on screen, and the page took the numbers away: no button -->
<div class="tgme_widget_message js-widget_message" data-post="example_channel/42">
  <div class="tgme_widget_message_text">A second one.</div>
  <span class="tgme_widget_message_meta"><a class="tgme_widget_message_date" href="https://t.me/example_channel/42"><time>12:00</time></a></span>
</div>
<!-- its link names another message: no button -->
<div class="tgme_widget_message js-widget_message" data-post="example_channel/43">
  <span class="tgme_widget_message_meta"><a class="tgme_widget_message_date" href="https://t.me/example_channel/44"><time>12:00</time></a></span>
</div>
</section>
</body>
</html>
```

and `test/telegram.test.ts`, the cases of this site, with:

```ts
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { itemsOf, keyOf, scanPage } from '../harness/check';
import { telegram } from '../src/modules/telegram';

const VIEW_41 = 'eyJjIjotMTIzNDU2Nzg5MCwicCI6NDEsInQiOjE3NjcyNjg4MDAsImgiOiIwMTIzNDU2Nzg5YWJjZGVmMDEifQ'; // {"c":-1234567890,"p":41,…}
const message = (post: string, view = '', link = `https://t.me/${post}`) =>
    `<div class="tgme_widget_message" data-post="${post}" ${view && `data-view="${view}"`}><a class="tgme_widget_message_date" href="${link}"><time>12:00</time></a></div>`;
/** What votes on the items of this page would be on, as the extension reads it. */
const keys = (html: string, address = 'https://t.me/s/example_channel') => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const url = new URL(address);
    return itemsOf(telegram, scanPage(telegram, doc, url), doc, url).items.map(keyOf);
};

describe('telegram', () => {
    it('the channel by its number', () => {
        expect(keys(message('example_channel/41', VIEW_41))).toEqual(['telegram/-1001234567890/41']);
    });

    it('a message the page took the number from: no button, whatever the others have', () => {
        expect(keys(message('example_channel/41', VIEW_41) + message('example_channel/42'))).toEqual(['telegram/-1001234567890/41']);
        expect(keys(message('example_channel/41'))).toEqual([]);
        expect(keys(message('example_channel/41', 'bm90IGpzb24'))).toEqual([]);
    });

    it('parts that do not agree: no button', () => {
        expect(keys(message('example_channel/42', VIEW_41))).toEqual([]); // the numbers of another message
        expect(keys(message('example_channel/41', VIEW_41, 'https://t.me/other_channel/41'))).toEqual([]); // the link of another channel
        expect(keys(message('example_channel/41', VIEW_41), 'https://t.me/s/other_channel')).toEqual([]); // the page of another channel
    });
});
```

Then write down what the module finds, read it, and run everything:

```sh
npm run update-expected
git add -N .      # so that git diff shows the new files too
git diff
npm run check
```

`test/fixtures/telegram/example.expected.json` must hold message 41, and not
the other two.

## 5. See your buttons

```sh
npm run dev:extension -- --module telegram
```

In `chrome://extensions` press the reload arrow of the developer extension
(in Firefox, **Reload** on the same page as before). That is needed only
when you change *which* module you work on: later changes load by
themselves, on open pages of the site too.

Open <https://t.me/s/telegram> and scroll up a little. The older messages have
their two buttons; the last ones, on screen when the page opened, have none
(step 3). Click a button and read the panel: the profile is `-100…`, the post
is the message's number, **Link** is the address those two give, and
**Read back** is how a public Lotus node reads the bytes of the vote.

Here the panel also says **"The module finds no item here now"**. That is no
mistake of the module: the message has been on screen since its button was
drawn, and Telegram has taken the number away.

## What the extension tells you

- **The badge** in the corner: the module is running, how many items have
  buttons, and what is wrong with what it found. No badge: the page is not
  covered by the module's `matches`.
- **"Wrong item"** in the panel: the site put another post into an element
  that already had a button.
- **"–" on the buttons, "none yet" as the target in the panel**: the module
  says `platform: 'new:<id>'`, a network that has no number yet. The panel
  shows the item's link, and there is nothing to count or to vote on. That is
  normal until the network has its number: `npm run check` passes
  ([why](../doc/SITE-MODULES.md#a-network-that-has-no-number-yet)).
- **"not read"**: the node did not answer. It is never shown as zero. To read
  another node, or one on your machine, add `--node https://<host>` or
  `--node http://127.0.0.1:<port>` to `npm run dev:extension`.

## The rules that matter

- **A button is for the item shown, or there is none.** When the page does
  not say which item it is, return nothing.
- **The module points, the extension reads.** Ids come from addresses and
  id attributes, never from a text people write, and never from a name that
  can change hands.
- **In Firefox, `url.searchParams.values()`, `.keys()` and `.entries()`
  fail** in an extension's page script. `url.searchParams.get(name)` and
  `for (const [name, value] of url.searchParams)` work in every browser.
- **A module only reads links and ids**: no text, no request, no storage, no
  timer, no change to the page. `npm run lint` accepts a short list of names
  ([which](../doc/SITE-MODULES.md#what-a-module-can-use)), and the developer
  extension does not build a module that uses others.
- `id`, `label`, `platform`, `origins` and `matches` are plain strings.

All of it is in [doc/SITE-MODULES.md](../doc/SITE-MODULES.md); how to send
it is in [CONTRIBUTING.md](../CONTRIBUTING.md).
