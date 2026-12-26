# Architecture

apezzi is an Angular 22 standalone PWA for phones. The data lives in each phone's IndexedDB; two phones that share a ledger exchange it, encrypted, through `server/sync.php`. [SPEC.md](SPEC.md) says what it does; this file says how, and why.

## Data

| File in `src/app/ledger/` | Holds |
|---|---|
| `records.ts` | the kinds of records and their fields |
| `ledger-database.ts` | IndexedDB: all-or-nothing writes, one retry on a new connection; `records` are shared, `device` is this phone's: who I am, the invite with its secret, the sync journal |
| `ledger.ts` | the `Ledger` service: signals to read, async methods to write |
| `balance.ts`, `money.ts`, `plain-date.ts` | pure functions for balance, cents and days |

- **Memory mirrors the database.** `Ledger` loads every record at the start. A write reaches the signals only after its transaction has completed, so nothing unsaved is ever shown as saved.
- **Other tabs** (or the installed app beside the browser) reload over a `BroadcastChannel` after each write.
- **iOS drops IndexedDB connections** of apps in the background, hence the retry.

### Rules for sync

The phones merge records field by field against the last common version. Hence:

- A row is `{id, current}`; `current` is what is sent. Versions and common states are in the journal.
- Ids are 128 random bits as base64url, so two phones never pick the same one.
- **Payments are the exception:** the nth one has the starting balance's id plus n. Two phones that settle without knowing of each other write the same record, which merges into one payment instead of counting twice.
- A deletion leaves the tombstone `{format, kind, deleted: true}`. An edit never brings a deleted record back.
- An edit writes only the fields that changed, onto the record as stored at that moment.
- **Values that only make sense together are one field.** An expense has no amount: it has `shares`, whose sum is the amount, so that a merge can't produce shares that don't add up. The starting balance keeps debtor and amount in `balance`.
- The starting-balance record is created with the two people, so that two phones can't each add one.
- Which person is "me" belongs to the phone and is stored apart from the records.

## Sync

`src/app/sync/` knows nothing of expenses or Angular. `src/app/sharing/` connects it to the app:

| File | Does |
|---|---|
| `sharing.ts` | runs a `SyncClient` while the ledger has an invite, makes links, checks invites |
| `invite-address.ts` | takes `#join=…` out of the address before the router, which uses the hash too, and out of the history |
| `shared-ledger.ts` | pulls a shared ledger into memory, to look at before joining |
| `join-view.ts` | asks who I am and what may be replaced |
| `sync-sign.ts` | the sign when something is off |

- **`Ledger` is the `SyncStore`.** Each step of sync reads and writes records and journal in one IndexedDB transaction, so an edit can't slip in between.
- **Joining is one transaction** that replaces records, journal, invite and "me" with what was pulled before. An interrupted join leaves the phone as it was; merging instead would double the people and the starting balance.
- **The server is always `sync.php` beside the app.** An invite naming any other address is refused, as whoever made it up could read everything.
- **Other tabs** learn of a join or a new invite as of any write, and reconnect.

## Interface

- `AppComponent` shows progress while loading, a retry when loading fails, the names form until there are two people, and the routes after that. Views can rely on loaded data.
- `ExpenseForm` serves both entry and editing. It reads its expense once, so a change arriving from elsewhere can't replace what is being typed, and compares with that same reading when it saves, so that it can't undo such a change either. The forms in the settings follow such changes field by field until something is typed.
- `FormDraft` keeps what is typed on home in `localStorage`, which is written at once, before iOS can drop the app. Each window keeps its own draft and holds a Web Lock on it, so that a new window takes over only drafts whose window is gone. The draft carries the id of the expense it becomes and is dropped once the ledger has that id, so a draft that comes back after saving isn't saved twice.
- Actions that need a confirmation use `ConfirmDialog`, which stays open with an error if the action fails.
- Bulma through SCSS; `src/styles.scss` imports only the modules in use. Dark and mobile only.
- **Icons only**, wrapped in `<span class="icon">`, with an `aria-label` where they carry meaning.

## Routing

Hash-based, since GitHub Pages can't rewrite paths: `/`, `/expense/:id`, `/payment/:id`, `/settings`.

## PWA

- The icons are in `app-icons/`, because stock Apache maps `/icons/` to a folder of its own.
- The service worker prefetches the app, fonts and icons, and runs in production builds only.
- Requests to `sync.php` bypass it (`ngsw-bypass`). It puts storing the app off until 5 s pass without a request, for up to 30 s, and sync asks every 5 s. A localhost build doesn't wait, so try this under another host name.
- It works only if the build's base href is the path it is served under: use `make build`, not `npm run build`, to try the app offline.
