# Security

## Reporting a vulnerability

Report a vulnerability in a module, the SDK or the Lotus extension
privately. Do not open a public issue or pull request for it.

Use GitHub's private vulnerability reporting: the **Security** tab of this
repository, then **Report a vulnerability**.

Say what you found, where (file, site, page), and how to reproduce it. A
saved page that shows the problem helps; anonymise it first as
`test/fixtures/README.md` says.

## What a module is, and what stands between it and harm

A site module is code. It runs inside the Lotus browser extension's
content script on the sites it declares, next to the page's own code.
What stands between a module and harm today, from the strongest control
to the weakest:

1. **Review.** Every pull request that changes a module or the SDK is
   reviewed by a maintainer before it is merged.
2. **The pinned commit.** The extension is built from the Lotus sources,
   which name one commit of this repository and the SHA-256 of the module
   files at that commit; the build refuses any other content. Nothing that
   was not reviewed and pinned is built into the extension, and a new commit
   here changes nothing in the extension until the maintainers pin it.
3. **The extension's own checks at run time.**
   - A module's job is to return what it finds. The extension's content
     runtime draws the buttons (in a closed shadow root) and counts only
     the user's own clicks on them (trusted events), not clicks made by
     page scripts.
   - The background checks the sender of every message against the sites of
     the module (the origins it declares; for Wikipedia, which declares
     none, a host pattern) and the user's switch for that site, and checks
     every target again (platform, profile, post id, entity key) before it
     signs anything. Signing happens in the background, never in a page.
   - One-click votes (the default amount, wallet unlocked, the setting on)
     are limited to 6 a minute. Beyond that, and for any other vote
     (right-click, locked wallet, one-click votes off), the extension asks
     in its own confirmation window. Payments always go through that
     window.
4. **The lint and the tests** (`npm run lint`, `test/contract.test.ts`,
   `test/harness.test.ts`) catch honest mistakes early: network, storage,
   timers, page changes, imports from outside the SDK. They are not a
   sandbox.

These controls limit what a faulty module can do; the run-time checks and
the lint do not by themselves make a module harmless. Review and the
pinned commit are what the extension relies on today, so a module written
outside the project is reviewed and merged here, and is built into a
released extension only once the work under "Planned" below is finished.

## Where a module's code runs outside the extension

- **The tests** (`npm test`) load the modules in Node, with no isolation:
  the traps of `harness/fixtures.ts` find mistakes, they hold nothing back.
  Pull requests are tested on GitHub's runners only (CONTRIBUTING.md,
  "Reviewing a pull request").
- **The developer extension** (`npm run dev:extension`) never runs a module
  on the machine. Its script lints `src/modules`, reads the module's id,
  label, platform, origins and match patterns from the source text
  (`scripts/module-facts.mjs`: plain literals, or the build stops), checks
  the match patterns itself, and bundles the code. In the browser it asks
  for the module's sites and the score server, and holds no wallet.
- **The playground** bundles the modules; they run in its page only, under
  its Content-Security-Policy.

## A button is for the item shown, or there is none

A module fails closed: when it cannot tell from the markup which item an
element is, it finds nothing there. A missing button is a known limit; a
button that votes on another item than the one the user sees is a bug.

The X module (`src/modules/twitter.ts`):

- **Signed in** (X's post header, `data-testid="User-Name"`, in the
  article): exactly one such header outside a reliably isolated quote (an
  article inside the post, or a div[role=link] quote box); the post's own
  links (outside quotes, cards, the text and nested articles) all of one
  post, of that header's handle; its date link inside that header, or the
  article is the main post of a post's page and the post is the address's.
- **Signed out** (no such header): buttons only on a post's own page
  (/<handle>/status/<id>), on its main post (the first post). The post id
  is the address's; the handle is the address's too, or, when the address
  names none (/i/status/<id>, /i/web/status/<id>), the one of the post's
  own date link. The
  article is verified as that post by its own date link. No button on
  signed-out timelines, profiles or replies.
- On a post's page, the main post (signed in, tabindex -1; signed out, the
  first post) must be the address's post, and no other post takes the
  address's id under another handle.
- A link counts only as https on x.com, www.x.com, twitter.com or
  mobile.twitter.com, or site-relative.

No other post gets a button. A profile page gets one button for the
profile of the address, only when X's name box or profile header is in the
page (X's signed-in markup). Lotus Desktop's X reader lists its posts by
the same rule.

## Planned (not built)

Modules are to receive a narrow, read-only view of the page (query
selectors, `closest`, `getAttribute`, the text of an element, the page
address) in place of the page itself, so that a module is handed only what
it needs to read. Open an issue to discuss it before any work on it.
