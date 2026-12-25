# Add a new social network to Lotus

RANK lets people vote for or against a profile or a post by burning XPI.
Votes are public and stay on the chain. "Adding a network" means teaching
the Lotus apps where the posts and profiles of one web site are, and which
stable id each one has, so that a vote button can appear next to them.

This page is the starting point. It says what you can do today with this
repository alone, what comes next, and what you never need.

[What RANK is and how a vote is written](https://lotusia.network/docs/rank/)

## The three places a network can appear

| Where | What a contributor writes | State |
|---|---|---|
| **Browser extension**: buttons inside the network's own pages | A *site module*: a small TypeScript file that reads the page, with saved pages and tests. In this repository | **Works today**, on saved pages and in your own browser on the live site (below), for any network |
| **Every app, from a link** (phones: Share or Paste; Lotus Desktop; the extension's popup) | A *network definition*: one data file that says which addresses of the site are posts and profiles and how their ids are formed, with test cases. No code | **Files can be written today**, in [lotus-networks](https://github.com/LotusDevOrg/lotus-networks). No released app reads them yet |
| **Lotus Desktop**: the network as a tab in the app | A *social module*: a small sandboxed program that points at the items in a picture of the page | Comes after: its kit and example are not published yet |

You can start with the first two now. This page is about the first; the
second has a guide in its own repository. The work on one is not lost for
the others: the hard part of all three is the same, and it is the part you do
first (step 2 below).

## What works today

Everything in this section needs only this repository, Git, Node.js 22.13
or later, npm, and Chrome or Firefox (140 or newer) for step 5. No account,
key, coin or other repository.

[Your first module](../docs/first-module.md) goes through the same steps
with a finished example, from the clone to a button on a live site.

### 1. Get the repository and run its checks

```sh
git clone https://github.com/LotusDevOrg/lotus-extension-modules.git
cd lotus-extension-modules
npm ci
npm run check
```

All checks pass on a fresh clone. If they do not, that is a bug of ours:
open an issue.

### 2. Decide what a vote is on, from addresses

Before any code, write down for your network:

- **What can be voted on**: posts, profiles, channels, videos.
- **The stable id of each, taken from its address** or from the item's own
  link on the page, never from text on the page. Prefer a number or a
  permanent id to a name that its owner can change. A handle in the
  address is accepted when the platform's votes already use it, as on X.
- **Can the name in the address change, or be given to somebody else
  later? Where does the site say so?** Give the link to the site's help page.
  [Your first module](../docs/first-module.md#3-find-the-link) shows one site
  where the address is enough (Ameba Blog) and one where it is not (Telegram).
- **Example addresses and the ids they give.** Include the mobile site,
  addresses with tracking parameters, and addresses that must give
  nothing (search, settings, login).
- **Does the site check the name in a link?** On some sites a link holds a
  name and a number, and the site opens the item by the number alone,
  whatever name is written. Try it: swap the name in a real link and see
  whether the same item opens. If it does, the name in a link proves
  nothing, and the module must also point at the author's own link in the item
  (`authorLink`).
- **The item's number.** A plain RANK vote carries a post id of at most
  8 bytes. A numeric id fits. Say what the id looks like: a site whose
  post ids have another form votes on profiles only, or on entities, today.

Put this in a **"New site module" issue** (the form asks these questions).
The form also asks for the RANK platform: "a network without a number", or
one of the few that have theirs. For a new network, a maintainer confirms the
ids and assigns its number in the issue; that number is not yours to choose.

You don't have to wait for the answer to write the module. Write
`platform: 'new:<id>'` in it, with an id for the network (`'new:skylog'`):
`npm run check` accepts it like any other. The playground says that the network
has no number yet, and so does `npm run lint -- --release`
([how it goes on](SITE-MODULES.md#a-network-that-has-no-number-yet)).
Choose a name of its own: a definition whose name or id contains or imitates
the name of a known network (`telegramofficial`, `te1egram`) is refused when it
is proposed, and the maintainers give the number.
Nothing in `sdk/` changes for a new network, `RANK_PLATFORMS` included. Real
votes on that network start only once a released Lotus node knows its number.

### 3. Save pages

Save a few pages of the site from your own browser: a page with several
items, a single item's page, a profile, and pages where nothing can be
voted on (login, an error, a missing account). One of them has an item with a
link to another item before its own link (a post that quotes or mentions
another one): your module must not take it. Reduce and anonymise them as
[`test/fixtures/README.md`](../test/fixtures/README.md) says: no real name,
handle, id, text, date, count, picture, cookie or token stays in a saved
page. They must be your own captures.

### 4. Write the module and its tests

```sh
npm run new-module -- ameblo --site https://ameblo.jp
```

writes a small module that passes the checks on a made-up page, with that
page and its test. Replace the lines marked `TODO` and the made-up page.

Follow [`doc/SITE-MODULES.md`](SITE-MODULES.md) (the interface and the
rules) and [`CONTRIBUTING.md`](../CONTRIBUTING.md). In short:

- `src/modules/<id>.ts`, listed in `src/modules/index.ts`;
- for each saved page, an `.expected.json` with what must be found on it;
- `test/<id>.test.ts` for the site's own cases.

The rule above all others: **when the page does not say for certain which
item an element is, find nothing there.** A missing button is a limit. A
button that votes on another item than the one shown is a bug.

A module only reads the page. It never fetches, stores, clicks, changes the
page or sets a timer; `npm run lint` tells you at the line that does.

### 5. Look at it

```sh
npm run playground
```

Open `dist/playground/index.html` from disk, choose your saved page and
your module: a mark shows where each button would go, with the list of
items found.

Then on the live site, with the real buttons:

```sh
npm run dev:extension -- --module ameblo
```

builds a small developer extension in `dist/dev-extension`, for Chrome and
for Firefox ([how to load it](../docs/first-module.md#1-see-real-buttons)).
A click shows what the vote would be on and, for a network that has a
number, the bytes of the vote. Nothing is signed or sent, and there is no
wallet in it. Scores come from a public Lotus node; a network that the node
does not know shows "–", never zero votes.

### 6. Open a pull request

One site per pull request, with its saved pages and tests, each commit
signed off (`CONTRIBUTING.md`). CI runs `npm run check`. A maintainer
reviews the whole module.

## What you cannot do yet, and what comes next

- **Real votes from your module.** In the developer extension a vote is
  simulated.
- **Your module in the released extension.** A merged module is built into
  the Lotus extension only after the safety work for modules written
  outside the project is finished. Until then your work is reviewed and
  merged here. This is said plainly so that nobody waits for a date that
  was not given.
- **Phones and "vote on this link".** They will use the network definition,
  the data file, of
  [lotus-networks](https://github.com/LotusDevOrg/lotus-networks). You can
  write it there today; no released app reads it yet. What you wrote down in
  step 2 is what that file holds: the addresses, the ids, the test cases.
- **Lotus Desktop tab.** It will use a social module of its own kind. Its
  kit is not published yet.

This page is updated each time one of these becomes available.

## What you never need

- Access to any other Lotus repository, or to the source of the apps.
- A wallet, coins, a key or an account with us. Nothing here sends a vote.
- A translation. Write English; the words users see are translated by the
  maintainers.
- Our machines. Every check runs on your computer and on GitHub.

## Questions, and security

- A question about a network or the interface: open an issue here.
- A vulnerability: report it privately, as [`SECURITY.md`](../SECURITY.md)
  says. Not in a public issue.
