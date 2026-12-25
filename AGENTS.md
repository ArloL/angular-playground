# CLAUDE.md

For full details see @CONTRIBUTING.md and @ARCHITECTURE.md.

## Commands

- `npm test` — Run unit tests
- `npm run lint` — ESLint (warnings treated as errors)
- `npm run format` — Run Prettier for formatting
- `npm run e2e` — Playwright visual regression tests (starts dev server automatically)
- `npm run e2e:sync` — Two phones on the real `server/sync.php`; needs `php` and `mysqld`, see README.md
- `npm start` — Dev server on port 58967, served under `/angular-playground/`

IMPORTANT: Always run `npm test`, `npm run lint`, and `npm run format:check` after making changes. Do not consider work done if any of these fail.

## Architecture

- Angular 22 standalone PWA — **no NgModules**. All components use `standalone: true`.
- **Mobile-only UI.** Do not add styles or layouts for larger viewports.
- **Icons only.** Use icons instead of text for buttons, labels, errors, and all UI elements. Do not use English text in the UI; names, amounts and dates are text. Every icon that carries meaning needs an `aria-label`.
- All data is in `Ledger` (`src/app/ledger/ledger.ts`): signals to read, async methods to write, IndexedDB behind it. `Sharing` (`src/app/sharing/sharing.ts`) keeps it in sync with the other phone.
- The invite's secret MUST never be logged, exported or sent anywhere.
- Every `Ledger` write MUST be wrapped in `try/catch`. On failure show `<apezzi-save-error>` and keep what was entered.
- Money is integer cents, days are `YYYY-MM-DD` text. Never use floats or `Date` for either.
- Sync merges records field by field; no field may be called `marks`. Values that must change together belong in one field.
- Bulma v1.0.4 CSS framework via SCSS.

## Code style

- Use `inject()` for dependency injection, not constructor parameters.
- Use Angular signals (`signal`, `computed`, `input`, `output`, `model`) for reactive state.
- Use `@if` / `@for` template control flow, not structural directives.
- `readonly` for properties initialized by `input`, `model`, `output`, and queries.
- `protected` for members read from the component template.
- **No type suffixes in class names** — use `UserDataClient`, not `UserService`. Exceptions: Pipes and NgModules.
- No `any` — use `unknown` or specific types.
- No default exports. Use named exports only.
- `const` by default. `let` only when reassignment is needed. Never `var`.

## `data-testid` attributes

- Every interactive element (`<button>`, `<a>`, `<input>`, `<select>`, etc.) MUST have a `data-testid` attribute for e2e test selectors. Use kebab-case names describing purpose (e.g. `save-button`, `group-name-input`). See @CONTRIBUTING.md for full details.

## E2E snapshots

Snapshots are platform-specific (Linux). Run `npm run e2e:update` on Linux to regenerate baselines. Commit updated snapshots when visual changes are intentional.

## Working style

- **SPEC.md is the specification.** It contains everything the app is supposed to become now. If something is unclear, ask. Keep it up to date as work progresses. 
- **TODO.md is the task list.** Each item is a user-facing feature. Work through it in order. Check it at the start of each session and keep it up to date as work progresses.
- **No upfront preparatory tasks.** Model changes, service additions, new imports, and routing updates are done inline as part of the feature that needs them — not as separate preceding tasks.
