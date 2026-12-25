# From version 1 of the interface to version 2

A module used to say **what** a vote is on (`target`) and what the button
reads (`label`). Now it points at **the item's own link**, and the extension
reads the rest from the address of that link. Finding the items, `anchor`,
`place`, `matches` and your saved pages stay as they are.

`npm run lint` says, line by line, what is left to change.

| Version 1 | Version 2 |
|---|---|
| | `sdk: SDK_VERSION` |
| `scan(root: ParentNode, url)` | `scan(page: Page, url)` |
| `scanItem(el: Element, url)` | `scanItem(el: PageElement, url, page: Page)` |
| `scanPage(doc: Document, url)` | `scanPage(page: Page, url)` |
| `target`, `label` | `link`: the item's own `<a href>`, inside `container`. Also `authorLink`, when the item shows its author, and `idElement`, when the link does not hold the item's number ([when](SITE-MODULES.md#what-the-extension-does-with-an-item)) |
| your network added to `RANK_PLATFORMS`, or `'skylog' as RankPlatform` | `platform: 'new:skylog'`, and `sdk/index.ts` as it was ([why](SITE-MODULES.md#a-network-that-has-no-number-yet)) |
| `new Set([…])` or a list outside functions | a list with `as const`, or the `Set` inside the function ([how a module is written](SITE-MODULES.md#how-a-module-is-written)) |
| `key` in `.expected.json` | written again by `LOTUS_UPDATE_EXPECTED=1 npm test`: read the diff |

The same small module, for a made-up network without a number.

## Before

```ts
import type { Found, RankPlatform, SiteModule } from 'lotus-site-sdk';

const POST = /^(?:https:\/\/skylog\.example)?\/([a-z0-9-]+)\/entry-([0-9]+)\.html$/;

function postOf(el: Element): Found | null {
    const link = el.querySelector('a.date[href]');
    const ids = link && POST.exec(link.getAttribute('href') ?? '');
    if (!link || !ids) return null;
    return {
        kind: 'post',
        target: { platform: 'skylog' as RankPlatform, profile: ids[1], post: ids[2] },
        anchor: link,
        place: 'after',
        container: el,
        label: `${ids[1]} · post ${ids[2]}`,
    };
}

export const skylog: SiteModule = {
    id: 'skylog',
    label: 'Skylog',
    platform: 'skylog' as RankPlatform,
    origins: ['https://skylog.example'],
    matches: ['https://skylog.example/*'],
    itemSelector: 'article',

    scan(root: ParentNode): Found[] {
        return [...root.querySelectorAll('article')].flatMap((el) => postOf(el) ?? []);
    },

    scanItem(el: Element): Found | null {
        return postOf(el);
    },
};
```

## After

```ts
import { SDK_VERSION, type Found, type Page, type PageElement, type SiteModule } from 'lotus-site-sdk';

const POST = /^(?:https:\/\/skylog\.example)?\/[a-z0-9-]+\/entry-[0-9]+\.html$/;

function postOf(el: PageElement): Found | null {
    const link = el.querySelector('a.date[href]');
    if (!link || !POST.test(link.getAttribute('href') ?? '')) return null;
    return {
        kind: 'post',
        link,
        authorLink: el.querySelector('a.author[href]') ?? undefined,
        anchor: link,
        place: 'after',
        container: el,
    };
}

export const skylog: SiteModule = {
    sdk: SDK_VERSION,
    id: 'skylog',
    label: 'Skylog',
    platform: 'new:skylog',
    origins: ['https://skylog.example'],
    matches: ['https://skylog.example/*'],
    itemSelector: 'article',

    scan(page: Page): Found[] {
        return page.querySelectorAll('article').flatMap((el) => postOf(el) ?? []);
    },

    scanItem(el: PageElement): Found | null {
        return postOf(el);
    },
};
```

Its `.expected.json` now holds what the module points at:

```json
{
  "found": [
    {
      "kind": "post",
      "link": "https://skylog.example/yuki/entry-42.html",
      "authorLink": "https://skylog.example/yuki",
      "button": { "place": "after", "anchor": "a" }
    }
  ]
}
```
