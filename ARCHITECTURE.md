# Architecture

apezzi is an Angular 22 standalone PWA for phones. It has no server: the data lives in the browser's IndexedDB. [SPEC.md](SPEC.md) says what it does; this file says how, and why.

## Data

| File in `src/app/ledger/` | Holds |
|---|---|
| `records.ts` | the kinds of records and their fields |
| `ledger-database.ts` | IndexedDB: all-or-nothing writes, one retry on a new connection |
| `ledger.ts` | the `Ledger` service: signals to read, async methods to write |
| `balance.ts`, `money.ts`, `plain-date.ts` | pure functions for balance, cents and days |

- **Memory mirrors the database.** `Ledger` loads every record at the start. A write reaches the signals only after its transaction has completed, so nothing unsaved is ever shown as saved.
- **Other tabs** (or the installed app beside the browser) reload over a `BroadcastChannel` after each write.
- **iOS drops IndexedDB connections** of apps in the background, hence the retry.

### Ready for sync

Two phones will exchange these records, encrypted, and merge them field by field against the last common version. Until then the data already keeps to these rules:

- A row is `{id, current}`. `current` is what will be sent; versions will sit beside it.
- Ids are 128 random bits as base64url, so two phones never pick the same one.
- A deletion leaves the tombstone `{format, kind, deleted: true}`. An edit never brings a deleted record back.
- An edit writes only the fields that changed, onto the record as stored at that moment.
- **Values that only make sense together are one field.** An expense has no amount: it has `shares`, whose sum is the amount, so that a merge can't produce shares that don't add up. The starting balance keeps debtor and amount in `balance`.
- The starting-balance record is created with the two people, so that two phones can't each add one.
- Which person is "me" belongs to the phone and is stored apart from the records.

## Interface

- `AppComponent` shows progress while loading, a retry when loading fails, the names form until there are two people, and the routes after that. Views can rely on loaded data.
- `ExpenseForm` serves both entry and editing. It reads its expense once, so a change arriving from elsewhere can't replace what is being typed, and compares with that same reading when it saves, so that it can't undo such a change either.
- Actions that need a confirmation use `ConfirmDialog`, which stays open with an error if the action fails.
- Bulma through SCSS; `src/styles.scss` imports only the modules in use. Dark and mobile only.
- **Icons only**, wrapped in `<span class="icon">`, with an `aria-label` where they carry meaning.

## Routing

Hash-based, since GitHub Pages can't rewrite paths: `/`, `/expense/:id`, `/payment/:id`, `/settings`.

## PWA

- The icons are in `app-icons/`, because stock Apache maps `/icons/` to a folder of its own.
- The service worker prefetches the app, fonts and icons, and runs in production builds only.
- It works only if the build's base href is the path it is served under: use `make build`, not `npm run build`, to try the app offline.
