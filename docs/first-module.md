# Your first module, from clone to a working button

You need Node.js 22.13 or newer, and Chrome or Firefox. Nothing else: no
wallet, no account, no access to anything private. Votes are **simulated**:
a click shows the vote that would be made, and nothing is signed or sent.

## 0. Before you start: the interface will change once

The next version of the module interface is being written. A module of
today keeps its knowledge of the site; what it *returns* changes. Write it
like this now, and the change is small:

- **Start from the item's own link**, the `<a href>` that leads to it.
- **Read only links and id attributes** (`href`, `id`, `data-…`), never the
  text of the page.
- **Keep the code that works out ids in one small function.** That part
  goes away.

What you will change then:

| Today | Next version |
|---|---|
| | One more field: `sdk: SDK_VERSION` |
| `scan(root, url)`, `scanItem(el, url)`, `scanPage(doc, url)` | `scan(page, url)`, `scanItem(el, url, page)`, `scanPage(page, url)` |
| A new network: `platform: 'my-network' as RankPlatform` | `platform: 'new:my-network'` |
| `Element`, `Document` | `PageElement`, `Page`: selectors, steps in the tree and the allowed attributes; no text, no `ownerDocument` |
| Selectors kept in an object: `const SEL = { … }` | `const SEL = { … } as const` |
| `target` and `label` | `link`, the item's own `<a href>`, inside `container`; also `authorLink` when the item shows its author, and `idElement` when the id is elsewhere on the page. The extension works out the target and writes the words |
| `npm run lint` refuses a list of names | It accepts a short list of names and refuses the rest. `atob`, used in the example below, is not on it: a function of the SDK reads such an attribute |

Finding the items, `anchor`, `place`, `matches` and your saved pages stay.
Their expected results are written again with `npm run update-expected`.
The details can still move until that version is here.

## 1. See real buttons

```sh
npm ci
npm run dev:extension -- --module wikipedia
```

Leave it running: it builds again at every change. Then load it once:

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

## 3. Find the ids

A vote stays, so it needs an id that stays. Before any code, answer this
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
  If the page has none, say so in your issue before you write the module.

Then ask it of the **letter case**: is `/Name/` the same page as `/name/`?
Open a real address with the name in capitals:

- **The page is not found.** Then only one way of writing it is right. Accept
  that one in your pattern and leave the id as it is. On Ameba Blog
  `/staff/` opens and `/STAFF/` does not: `[a-z0-9-]` in the pattern, no `i`
  at its end.
- **The same page opens.** Then write the id in lower case
  (`ids[1].toLowerCase()`), or the votes on one page are counted as two. X
  handles are like this.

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

- The message: `data-post="telegram/441"`, and the date is a link to
  `https://t.me/telegram/441`. Its number is 441.
- The channel: `telegram` is a name, and a name can pass to somebody else.
  Votes on Telegram use the channel's **number**. It is in `data-view`,
  which is base64url text: `{"c":-1005640892,"p":441,…}`. A chat id is
  `-100` and those ten digits.
- One trap, seen only on the live page: Telegram removes `data-view` from a
  message once it was on screen. The other messages of the page still have
  it, and the channel is the same.

Replace `src/modules/telegram.ts` with:

```ts
// SPDX-License-Identifier: MIT
// Telegram: the messages of a public channel's page (https://t.me/s/<name>).
//
// A vote names a channel by its number, never by its name: a name can
// change hands. The page gives the number in the data-view attribute of its
// messages (base64url JSON: "c" the channel, "p" the message), and removes
// the attribute from a message once it was on screen. So the channel's
// number is read from any message of the page that still has it, and the
// message's own number from its link. No number on the page: no button.
import type { Found, SiteModule } from 'lotus-site-sdk';

const MESSAGE = '.tgme_widget_message[data-post]';

/** "<channel's name>/<message's number>" of a message, in lower case. */
function postOf(el: Element): { handle: string; postId: string } | null {
    const m = /^([a-z][a-z0-9_]{3,31})\/([1-9][0-9]{0,18})$/.exec((el.getAttribute('data-post') || '').toLowerCase());
    return m ? { handle: m[1], postId: m[2] } : null;
}

/** The numbers in a message's data-view, or null. */
function viewOf(el: Element): { channelId: string; postId: string } | null {
    try {
        const text = atob((el.getAttribute('data-view') || '').replace(/-/g, '+').replace(/_/g, '/'));
        // Exactly ten digits: "-100" and the number is then the channel's chat id.
        const m = /^\{"c":-([1-9][0-9]{9}),"p":([1-9][0-9]{0,18}),/.exec(text);
        return m ? { channelId: m[1], postId: m[2] } : null;
    } catch {
        return null;
    }
}

/** The number of the channel `handle`: the one all its messages that still carry it agree on. */
function channelNumber(doc: Document, handle: string): string | null {
    const numbers = new Set<string>();
    for (const el of doc.querySelectorAll(`${MESSAGE}[data-view]`)) {
        const post = postOf(el);
        if (!post || post.handle !== handle) continue;
        const view = viewOf(el);
        if (!view || view.postId !== post.postId) return null;
        numbers.add(view.channelId);
    }
    return numbers.size === 1 ? [...numbers][0] : null;
}

/** The message an element is, or null: the page, the message and its own link must name the same one. */
function messageOf(el: Element, url: URL): Found | null {
    const page = /^\/s\/([A-Za-z0-9_]+)(?:\/|$)/.exec(url.pathname);
    const post = postOf(el);
    const link = el.querySelector('a.tgme_widget_message_date[href]');
    if (!page || !post || !link || post.handle !== page[1].toLowerCase()) return null;
    if ((link.getAttribute('href') || '').toLowerCase() !== `https://t.me/${post.handle}/${post.postId}`) return null;
    const channel = channelNumber(el.ownerDocument, post.handle);
    if (!channel) return null;
    return {
        kind: 'post',
        target: { platform: 'telegram', profile: `-100${channel}`, post: post.postId },
        anchor: link,
        place: 'after',
        container: el,
        label: `@${post.handle} · message ${post.postId}`,
    };
}

export const telegram: SiteModule = {
    id: 'telegram',
    label: 'Telegram (public channels)',
    platform: 'telegram',
    origins: ['https://t.me'],
    matches: ['https://t.me/s/*'],
    itemSelector: MESSAGE,

    scan(root: ParentNode, url: URL): Found[] {
        return [...root.querySelectorAll(MESSAGE)].map((el) => messageOf(el, url)).filter((f) => f !== null);
    },

    scanItem(el: Element, url: URL): Found | null {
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
<!-- was on screen: the page took the numbers away -->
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
import { keyOf } from '../harness/check';
import { telegram } from '../src/modules/telegram';

const VIEW_41 = 'eyJjIjotMTIzNDU2Nzg5MCwicCI6NDEsInQiOjE3NjcyNjg4MDAsImgiOiIwMTIzNDU2Nzg5YWJjZGVmMDEifQ'; // {"c":-1234567890,"p":41,…}
const message = (post: string, view = '', link = `https://t.me/${post}`) =>
    `<div class="tgme_widget_message" data-post="${post}" ${view && `data-view="${view}"`}><a class="tgme_widget_message_date" href="${link}"><time>12:00</time></a></div>`;
const keys = (html: string, address = 'https://t.me/s/example_channel') => telegram.scan(new DOMParser().parseFromString(html, 'text/html'), new URL(address)).map(keyOf);

describe('telegram', () => {
    it('the channel by its number, also for a message the page took the numbers from', () => {
        expect(keys(message('example_channel/41', VIEW_41) + message('example_channel/42'))).toEqual(['telegram/-1001234567890/41', 'telegram/-1001234567890/42']);
    });

    it('no number of the channel on the page: no button', () => {
        expect(keys(message('example_channel/41') + message('example_channel/42'))).toEqual([]);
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
git diff
npm run check
```

`test/fixtures/telegram/example.expected.json` must hold messages 41 and 42,
and not the third one.

## 5. See your buttons

```sh
npm run dev:extension -- --module telegram
```

In `chrome://extensions` press the reload arrow of the developer extension
(in Firefox, **Reload** on the same page as before). That is needed only
when you change *which* module you work on: later changes load by
themselves, on open pages of the site too.

Open <https://t.me/s/telegram>. Every message has its two buttons. Click
one and read the panel: the profile is `-100…`, the post is the message's
number, and **Read back** is how a public Lotus node reads those bytes.
The panel notes that the link does not hold the profile: on Telegram it has
the channel's name in its place.

## What the extension tells you

- **The badge** in the corner: the module is running, how many items have
  buttons, and what is wrong with what it found. No badge: the page is not
  covered by the module's `matches`.
- **"Wrong item"** in the panel: the site put another post into an element
  that already had a button.
- **"–" on the buttons, "not known by the node yet" in the panel**: the
  network has no name in the node yet, so no count exists. Your module
  works all the same, and `npm run check` passes with a notice. Maintainers
  assign the network its number in the issue
  ([CONTRIBUTING.md](../CONTRIBUTING.md)); leave `sdk/index.ts` as it is.
- **"No vote can be written", in red**: normal as long as your network has no
  number. The bytes of a vote hold that number, so there is nothing to show
  yet. The network, the item, the ids and the link in the panel are what to
  check.
- **"none shown" beside Link**: no link of the item holds both its profile and
  its post, or several do. The panel says which; it never shows an address
  that may be another item's.
- **"not read"**: the node did not answer. It is never shown as zero.

## The rules that matter

- **A button is for the item shown, or there is none.** When the page does
  not say which item it is, return nothing.
- **Ids come from addresses and the page's own data**, never from a text
  people write, and never from a name that can change hands.
- **In Firefox, `url.searchParams.values()`, `.keys()` and `.entries()`
  fail** in an extension's page script. `url.searchParams.get(name)` and
  `for (const [name, value] of url.searchParams)` work in every browser.
- **A module only reads the page**: no request, no storage, no timer, no
  change to the page. `npm run lint` checks it, and the developer extension
  does not build a module that breaks it.
- `id`, `label`, `platform`, `origins` and `matches` are plain strings.

All of it is in [doc/SITE-MODULES.md](../doc/SITE-MODULES.md); how to send
it is in [CONTRIBUTING.md](../CONTRIBUTING.md).
