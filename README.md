# apezzi

This project was generated with [Angular CLI](https://github.com/angular/angular-cli) version 18.2.9.

## Documentation

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — Application architecture, component patterns, state management, routing, and design decisions.
- **[CONTRIBUTING.md](CONTRIBUTING.md)** — Build commands, testing, linting, formatting, git workflow, and style guides.
- **[CLAUDE.md](CLAUDE.md)** — References the docs above for use by [Claude Code](https://claude.ai/code).

## Development server

Run `npm start` for a dev server. Navigate to `http://localhost:58967/angular-playground/`. The application will automatically reload if you change any of the source files.

## Build

Run `npm run build` to build the project. The build artifacts will be stored in the `dist/` directory.

## Running unit tests

Run `npm test` to execute the unit tests via Vitest.

## Running end-to-end tests

Run `npm run e2e` to execute the end-to-end tests via Playwright.

## Sync server

`server/sync.php`, on PHP 8 with MySQL, keeps records that the devices encrypt, by the protocol of [breezy](https://github.com/ArloL/breezy)'s. `server/test.sh` tests it; it needs `php` and either `mysqld` on the `PATH` or a MySQL named by `APEZZI_TEST_DSN`.

`npm run sync-server` runs it for the dev server, which passes `sync.php` on to `http://127.0.0.1:58999/sync.php` or to the address in `APEZZI_SYNC_SERVER`. Only `scripts/build-site.sh` builds the app with sharing (`APEZZI_SYNC=true`); the Pages site has no server and hides it.

Every push to `main` builds the site for https://apezzi.k5d.de (`scripts/build-site.sh`) and uploads what changed over FTPS (`scripts/deploy.py`), with the `production` environment's secrets `APEZZI_SITE_URL`, `APEZZI_FTP_HOST`, `APEZZI_FTP_DIRECTORY`, `APEZZI_FTP_USER`, `APEZZI_FTP_PASSWORD`, `APEZZI_DATABASE_DSN`, `APEZZI_DATABASE_USER` and `APEZZI_DATABASE_PASSWORD`; without any of them it deploys nothing and stays green. The deploy writes the database's details to `config.php` next to `sync.php`, which `.htaccess` keeps from browsers (it needs `AllowOverride AuthConfig`). It creates the tables of `server/schema.sql` that are missing and changes none that exist.

After restoring a backup of the database, run `UPDATE spaces SET epoch = RANDOM_BYTES(16);` so that devices pull everything again and push what the backup lacks.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
