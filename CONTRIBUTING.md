# Contributing

This guide covers everything you need to develop, test, and submit changes to
this project.

## Build & Development Commands

- `npm start` — Dev server on port 58967, served under `/angular-playground/`
- `npm run build` — Production build (runs environment timestamp generation first)
- `npm test` — Run unit tests (Vitest)
- `npm run lint` — ESLint (warnings treated as errors)
- `npm run format:check` — Prettier check
- `npm run format` — Prettier auto-fix
- `npm run e2e` — Run Playwright e2e tests (starts dev server automatically)
- `npm run e2e:sync` — Run the tests with two phones against the real `server/sync.php`; needs `php` and `mysqld`
- `npm run sync-server` — `server/sync.php` for the dev server, on a throwaway MySQL
- `npm run e2e:update` — Update Playwright visual snapshots
- `make server` — Dev server with auto-open
- `make build` — Build with base-href and sync to `_site/`

## Git

- Make PRs easy to review by using focused commits and rewriting branch history
  if later changes make previous commits obsolete

## Testing

- After making code changes, run `npm test` and ensure all tests pass before considering the task complete.
- Do not mark work as done if tests are failing.
- Run `npm run lint` and fix any ESLint errors before finishing.
- Run `npm run format:check` and fix formatting issues with `npm run format` before finishing.

### `data-testid` Attributes

All interactive elements must have a `data-testid` attribute to support e2e test selectors. This includes buttons, links, inputs, selects, checkboxes, and any element with a click handler.

- **Naming:** Use lowercase kebab-case describing the element's purpose, e.g. `data-testid="save-button"`, `data-testid="group-name-input"`.
- **Scoping:** When multiple similar elements exist on a page (e.g. list items), the `data-testid` identifies the type of element. Tests can combine it with other selectors or indices to target a specific instance.
- **Required on:** `<button>`, `<a>` with `routerLink` or click handlers, `<input>`, `<select>`, `<textarea>`, and any element with `(click)` or similar event bindings.
- **Review:** PRs that add or change interactive elements without `data-testid` attributes will be asked to add them.

### E2E / Visual Regression Tests

Playwright runs visual regression tests against a mobile viewport (Pixel 5). Tests live in the `e2e/` directory with baseline screenshots in `e2e/*.spec.ts-snapshots/`.

- **CI:** The PR check workflow (`.github/workflows/pr-check.yaml`) installs Chromium, runs `npm run e2e`, and uploads the Playwright HTML report as an artifact on failure.
- **Two phones:** `e2e/sync.spec.ts` runs a Chromium and a WebKit context on the real `server/sync.php`. `npm run e2e` leaves it out unless `APEZZI_TEST_DSN` names a MySQL, as in CI.
- **Updating snapshots:** When a visual change is intentional, run `npm run e2e:update` locally on Linux to regenerate the baseline PNGs (snapshots are platform-specific). Without Linux, take the actual images from the `playwright-report` artifact of the failed PR check. Look at each before committing it.
- **Config:** `playwright.config.ts` — uses the dev server on port 58967, `Mobile Chrome` runs everything, `Mobile Safari` (WebKit) only the tests tagged `@keyboard`.

## TypeScript

Strict mode fully enabled including `strictTemplates`, `strictInjectionParameters`, and `strictInputAccessModifiers`. Target ES2022 with bundler module resolution.

## Style Guides

Follow the [Angular Style Guide](https://angular.dev/style-guide) and the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html). Key rules are summarized below.

### Angular Style Guide

- **Standalone only** — No NgModules. All components, directives, and pipes use `standalone: true` and import dependencies directly.
- **`inject()` over constructor injection** — Use the `inject` function for dependency injection instead of constructor parameters.
- **Signals** — Use Angular signals (`signal`, `computed`, `effect`, `input`, `output`, `model`) for reactive state.
- **`readonly` for Angular-initialized properties** — Mark properties initialized by `input`, `model`, `output`, and queries as `readonly`.
- **`protected` for template members** — Use `protected` access for members read from the component template, not `public`.
- **Class member ordering** — Group Angular-specific properties (injected dependencies, inputs, outputs, queries) near the top of the class, before methods.
- **File naming** — Hyphen-separated lowercase: `user-profile.ts`. Avoid generic names like `helpers.ts` or `utils.ts`.
- **No type suffixes in class names** — Name classes for what they do, not their Angular type. Use `UserDataClient` instead of `UserService`. Exceptions: Pipes and NgModules keep their suffixes.
- **Event handlers** — Name methods for what they do, not when they are called (e.g., `saveUser()` not `onSubmit()`).
- **Directive selectors** — Use an app-specific camelCase prefix for attribute selectors.
- **One concept per file** — Prefer one component, directive, or service per file. Keep files small.
- **Flat directory structure** — Keep directories as flat as possible. Group related files together without deep nesting.
- **Template control flow** — Use `@if` / `@for` blocks, not structural directives.

### Google TypeScript Style Guide

- **Naming conventions:**
  - `UpperCamelCase` — Classes, interfaces, types, enums, decorators, type parameters.
  - `lowerCamelCase` — Variables, functions, parameters, module aliases.
  - `UPPER_SNAKE_CASE` — Global constants and enum values.
  - Treat abbreviations as whole words: `loadHttpUrl`, not `loadHTTPURL`.
- **No `_` prefix/suffix** — Do not use leading or trailing underscores on identifiers, including private members.
- **Names must not duplicate type information** — e.g., `name: string`, not `nameString: string`.
- **Descriptive names** — Names must be clear to a new reader. No ambiguous abbreviations.
- **`const` by default** — Use `const` unless reassignment is needed, then `let`. Never use `var`.
- **One variable per declaration** — No `let a = 1, b = 2;`.
- **Interfaces over type aliases** — Use `interface` for object shapes. Do not prefix interfaces (no `IFoo`).
- **No `any`** — Avoid `any`; prefer `unknown` or more specific types.
- **No default exports** — Use named exports only.
- **ES module imports** — Use `import {foo} from './bar';`. No `require`. Use relative paths within the project.
- **No namespaces** — Use separate files for code organization.
- **Use `enum`, not `const enum`**.
- **Comments** — Use `/** JSDoc */` for public API documentation. Use `//` for implementation notes. Do not use `/* block */` for multi-line comments.
