# The developer extension

`npm run dev:extension -- --module <name>` builds it: one module of
`src/modules` in the Lotus extension's own vote buttons, on the live site.
Votes are simulated. [docs/first-module.md](../docs/first-module.md) shows
how to use it.

## The files of `runtime/`

These eight are files of the Lotus extension, published with permission,
MIT:

| File | What it does |
|---|---|
| `content/runtime.ts` | Finds where the buttons go with a module, places them, asks for counts, reports a click |
| `content/schedule.ts` | Spreads the work over time on a busy page |
| `content/view.ts` | The look of the buttons |
| `content/words.ts` | The words on the buttons, in 11 languages |
| `core/format.ts` | Writes and reads amounts |
| `core/lang.ts` | Picks one of the 11 languages |
| `core/lru.ts` | A map of limited size |
| `core/words.ts` | Looks up a word in a language |

- `scripts/sync-runtime.mjs` writes them and `runtime.lock.json`. The code
  is the extension's, token for token. A copy starts with the license
  header, and some remarks are left out of its comments. The lock holds two
  hashes of each file: `source`, as it is in the extension, and `copy`, as
  it is here.
- Never edit them here: `npm test` fails when a copy is not the one the
  lock names, and when the lock is not the reviewed one. After a sync,
  read the new files, then write the lock's new SHA-256 in
  `test/no-wallet.test.ts`.

`core/ext.ts`, `core/site-module.ts` and `modules/types.ts` were written
for this repository, in place of the extension's own.

## What is not in it

No wallet, no key, no signature, nothing that sends a vote. A test
(`test/no-wallet.test.ts`) fails when such a file, import or name appears.
