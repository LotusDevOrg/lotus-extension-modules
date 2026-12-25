# Security

## Reporting a vulnerability

Report a vulnerability in a module, the SDK or the Lotus extension
privately, never in a public issue or pull request:
[report it here](https://github.com/LotusDevOrg/lotus-extension-modules/security/advisories/new),
or the **Security** tab of this repository, then **Report a vulnerability**.
Say what you found, where (file, site, page) and how to reproduce it. A saved
page that shows it helps; anonymise it first
([test/fixtures/README.md](test/fixtures/README.md#saving-a-page)).

## What a module is

A site module runs inside the Lotus browser extension's content script on
the sites it declares, next to the page's own code. This is what keeps a
module from doing harm, from the strongest control to the weakest.

## The controls

1. **Review.** Every pull request is read by a maintainer before it is
   merged. No check of this repository replaces it: the lint and the tests
   cannot say whether a module points at the link of the item the user sees,
   or at another link inside it.
2. **The pinned commit.** The extension is built from the Lotus sources,
   which name one commit of this repository and the SHA-256 of the module
   files at that commit; the build refuses any other content. Nothing that
   was not reviewed and pinned is built into the extension, and a new commit
   here changes nothing in the extension until the maintainers pin it.
3. **The extension's own checks at run time.**
   - A module only points at elements: the item's link, its author's, the
     place of the button. It holds no key, draws no button, sends no message,
     and says neither what the vote is on nor what the button and the
     confirmation read. The extension reads the target from the address of
     the link. The extension's content runtime draws the
     buttons (in a closed shadow root) and counts only the user's own
     clicks on them (trusted events), not clicks made by page scripts.
   - The background checks the sender of every message against the sites of
     the module (the origins it declares; for Wikipedia, which declares
     none, a host pattern) and the user's switch for that site, and checks
     every target again (platform, profile, post id, entity key) before it
     signs anything. Signing happens in the background, never in a page.
   - A vote is sent on the user's click on the extension's button: on X and
     Wikipedia at once with the default amount, when one-click votes are on and
     the wallet is unlocked, at most 6 such votes a minute; beyond that, for any
     other vote (right-click, locked wallet, one-click votes off) and on any
     other site, in the extension's own confirmation window. Payments always go
     through that window.
4. **The lint** (`npm run lint`) is a filter, not a sandbox: it keeps out
   what does not look like a module, and the review decides about the rest.
   It accepts a few forms of code (`scripts/shapes.mjs`; doc/SITE-MODULES.md,
   "How a module is written") and, in them, the few global names and members
   a module needs to find an element and read an address
   (`scripts/allowed.mjs`; "What a module can use"). It refuses everything
   else. It checks what a module says about itself, too
   (`harness/description.mjs`): one host per match pattern, `*.` for the sites
   of a short list only, no host that many people share, a network that has a
   number on its own sites only.
5. **The tests** (`test/contract.test.ts`, `test/harness.test.ts`) run every
   module on its saved pages through the page view (`harness/page-view.ts`:
   elements without text, form values, events or a way back to the page),
   with the network, storage and timers made to throw, and fail when the page
   changed. CI runs them on GitHub's own machines only.

These controls limit what a faulty module can do; the run-time checks and
the lint do not by themselves make a module harmless. Review and the pinned
commit are what the extension relies on. So a module written outside the
project is reviewed and merged here, and is built into a released extension
only once the safety work for such modules is finished (CONTRIBUTING.md,
"What a contributor cannot do yet"). The narrow, read-only view of the page
(`harness/page-view.ts`) is a part of that work: the tests and the developer
extension give a module that view, and never the page itself.

## What the lint and the tests cannot do

- **They judge a pull request with the pull request's own copy of them.** A
  change of `scripts/`, `harness/`, `test/`, the package files, the TypeScript
  and test settings or `.github/` changes the checks that then pass it. Such a
  pull request is read before anything of it is run, and never holds a module
  as well. `.github/CODEOWNERS` names who approves these files.
- **They run here, on the source.** The compiler, the built code and the live
  page are out of their sight. Marks that make a bundler leave calls out are
  refused, and the extension is to build modules with such marks turned off.
- **Two programs read a module**: TypeScript, for the checks, and the bundler,
  for what the browser runs. Texts they are known to read in two ways are
  refused (`test/two-readers.json`: `<!--`, a carriage return alone…), and
  there can be others. So the developer extension and the playground give the
  bundler what TypeScript wrote from the checked text, never the file, and
  read the finished script once more (`scripts/module-script.mjs`). `npm test`
  does not: it runs the files as they are.
- **They do not know whether a module finds the right thing.** That the link is
  the one of the item shown, and not one written in its text; that it stops (an
  endless loop, a slow regular expression); that it does the same on every page
  and on every day: a post's number tells its date.
- **A module can tell a saved page from a live one**, by what the saved page
  lacks (a script element, a number of links), and do something else there. The
  tests show what it does on the saved pages and nowhere else.
- **Some `data-*` attributes hold words.** A name that speaks of a secret or a
  person is refused (`data-token`, `data-email`); `data-tooltip` or
  `data-props` is not. The reviewer reads which ones a module asks for, and why.
- **The type of an object is TypeScript's word.** Which text a selector is,
  what a file keeps and what a function changes are read from how the code is
  written; for the object a member belongs to, the lint relies on the types,
  which cannot prove what a value is when the code runs.
- **The browser's names come from TypeScript's type files** and from a list
  taken from one version of Chrome (`scripts/browser-names.json`). A field that
  a later browser adds is refused because nothing declares it, not because it
  is known.
- **Letters that look the same** are refused in the code (ASCII only, or
  `\u…`), and mixed alphabets in a word of a label (Japanese, Chinese or Korean
  may follow Latin letters or come before them: `LINEマンガ`). An address in
  ASCII can still look like another one (`rn` and `m`): read the hosts of
  `matches` letter by letter.
- A narrow match pattern can still be a sensitive site (`accounts.…`, a bank):
  the reviewer decides which sites the extension asks for.

## Reviewing a pull request

- Read it before you run it. Its scripts, its tests and its packages are code
  that runs on your machine.
- Run it in a container without network, as a user without rights, on a copy
  that holds nothing else. Take the packages from the lockfile of `main`, not
  from the pull request's, and never run their install scripts:

  ```sh
  # in a new copy of the pull request, after `git diff --stat main -- package.json package-lock.json` shows nothing
  npm ci --ignore-scripts
  docker run --rm --init --network none --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 300 -m 3g -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/w -w /w \
    node:22-bookworm timeout 600 npm run check
  ```

- Check it with the checks of `main` as well: copy only the module, its saved
  pages, its test and its line in the list into a clean copy of `main`.
- Read every selector and every fallback (`??`, a second selector after a
  comma, `find`) behind `link`, and ask what keeps out the links in the text
  and in quotes. `el.querySelector('a.date') ?? el.querySelector('a[href*="/entry-"]')`
  passes every check while the site has `a.date`; the day the class changes,
  the button votes on whatever post the text links to. A fallback for `link`
  excludes the text by its place (`!a.closest('.text')`), or there is none:
  no button is the right answer to a changed page. The same for `authorLink`
  and `idElement`.
- Ask for a saved page where an item holds a link to another item before its
  own link, in the text or in a quote. Without one, the tests do not show
  which of the two the module takes.
- Compare the names of the module and of its network (`id`, `label`,
  `platform`) with the networks people know, by eye: a letter missing, doubled
  or changed ("Twiter"), a capital I for an l ("TeIegram"). The lint does not
  see these. Then look at whose sites `matches` names.
- Compare every line of the `.expected.json` files with the page in the
  playground: is it the item a reader sees there, and its author? The full
  blue outline is the link the vote is on: it is the item's own date or title,
  and not in its text. Look at the `kind` of each as well: on a network without
  a number, a post that is called a profile may share its container with
  another post, and so take that one's link.
- Look where each mark (▲▼) stands in the playground: inside the item with the
  full blue outline, as a reader sees it. The checks compare links. In a part of
  another post that holds no link (its text, its actions bar, a quoted post
  without its date), and in a flat list without a box around each post, they
  find nothing wrong, and the button seems to be the other post's.
- On a profile, look for somebody else beside the mark. The link of another
  profile there is no problem for the checks, and the vote would seem to be on
  that person.
- Look whether `container` (the dashed outline) is the whole item, and nothing
  else. A part of the item hides the item's other links, and no check finds
  that. With the whole list as the container of one item, the button can stand
  behind the item, right above the next one; the checks speak up only when two
  items share a container.

## Where a module's code runs outside the extension

- **The tests** (`npm test`) load the modules in Node, with no isolation:
  the traps of `harness/fixtures.ts` find mistakes, they hold nothing back.
  Pull requests are tested on GitHub's runners, or by a reviewer in a
  container ("Reviewing a pull request", above), never straight on a
  reviewer's machine.
- **The developer extension** (`npm run dev:extension`) never runs a module
  on the machine. Its script reads the files of `src/` and `sdk/` once and
  lints them, reads the module's id, label, platform, origins and match
  patterns from that text (`scripts/module-facts.mjs`: plain literals, or the
  build stops), checks the match patterns itself, and builds a script of the
  same text (`scripts/module-script.mjs`). Any other file in `src/` or `sdk/`
  stops the build. In the browser it asks for the module's sites and the score
  server, and holds no wallet.
- **The playground** is built the same way; the modules run in its page only,
  under its Content-Security-Policy.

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
  (/<handle>/status/<id>, or /i/status/<id> and /i/web/status/<id>, which
  name no author), on its main post (the first post), when its own date link
  is of the post the address names. No button on signed-out timelines,
  profiles or replies.
- On a post's page, the main post (signed in, tabindex -1; signed out, the
  first post) must be the address's post, and no other post takes the
  address's id under another handle.
- A link counts only as https on x.com, www.x.com, twitter.com or
  mobile.twitter.com, or site-relative.
- The author's link is returned with the post when it is in the post. X does
  not check the name in a post's address, so without that link the extension
  takes the author as unchecked.

No other post gets a button. A profile page gets one button for the
profile of the address, only when X's name box or profile header is in the
page (X's signed-in markup). Lotus Desktop's X reader lists its posts by
the same rule.
