# AGENTS.md

## Project overview

TYPO3 extension `typo3_pagetree_facets` (`konradmichalik/typo3-pagetree-facets`). It adds a filterable page tree: tokens like `doktype:1 is:empty` typed into the backend page tree search field (or entered through a modal, `Ctrl/Cmd+Shift+L`) narrow the tree to matching pages. It hooks into the core `BeforePageTreeIsFilteredEvent` and exposes an extensible `FacetInterface` API so third parties can add facets the same way the built-in ones are registered.

- Supported PHP and TYPO3 versions: `require` in `composer.json`
- Docs for users and integrators: `docs/` (`usage.md`, `configuration.md`, `reference.md`, `extending.md`, `background.md`), indexed in `docs/README.md`
- Contributor docs: `docs/development/` holds the binding UI design rules for the filter modal (`design-rules.md`) and the reference screens (`screens.md`). Any change to the modal follows `docs/development/design-rules.md`; a change that breaks a rule updates the rule in the same pull request

## Structure

- `Classes/Token/` `TokenParser` (phrase to tokens), `TokenSerializer` (its inverse), `ModalStateTokenBuilder`
- `Classes/Api/` public extension contracts: `FacetInterface`, `FilterOptionInterface`, `FilterContext`
- `Classes/Tab/` built-in facets (`DoktypeTab`, `LayoutTab`, `PageStateTab`, `SeoTab`, `RecordsTab`, `RawQueryTab`, ...), most extend `AbstractPagesQueryTab`
- `Classes/Option/` built-in filter options for vocabulary facets
- `Classes/Event/` `RegisterFacetsEvent`, `RegisterFilterOptionsEvent`
- `Classes/EventListener/` `PageTreeFilterListener` (the filter engine), `SearchResultLabelListener`, `BuiltInTabsListener`, `BuiltInOptionsListener`, `BackendAssetsListener`
- `Classes/Service/` registries (`FacetRegistry`, `OptionRegistry`), scope services, query helper, favorites, session filter
- `Classes/Controller/FacetsModalController.php` AJAX endpoints for the modal (routes in `Configuration/Backend/AjaxRoutes.php`)
- `Classes/Compatibility/V13/` TYPO3 13 compatibility code
- `Resources/Public/JavaScript/` `facets-modal.js`, `facets-toolbar.js` and `Filter/` modules
- `Resources/Private/Language/` `locallang.xlf` (shipped inline to the client, keep server-only labels out), `locallang_settings.xlf` (`ext_conf_template.txt` labels, each reads `Title: Description`), `locallang_tree.xlf`; each has a `de.` counterpart, keep their unit ids in sync
- `Tests/Unit/`, `Tests/Functional/`, `Tests/JavaScript/`, `Tests/Playwright/`
- `Tests/Functional/Fixtures/Extensions/` local-only fixture extensions: `example_tab` (third-party facet example) and `demo_content` (seeds demo pages)
- `.ddev/` and `Tests/Acceptance/Fixtures/`: files listed in `.ddev/addon-metadata/typo3-multi-version-extension/manifest.yaml` belong to the DDEV add-on `konradmichalik/ddev-typo3-multi-version-extension` and are never edited by hand. `config.yaml`, `docker-compose.zz-project.yaml` and the other files outside the manifest are the project's own
- `Tests/CGL/` separate Composer project with linters, PHPStan and Rector. Its `composer.lock` is committed and updated by Renovate, so tool releases only reach CI through a Renovate PR

## Architecture notes

- Facets are registered through `RegisterFacetsEvent`. Built-ins use the same path as third parties, there is no private shortcut. Built-ins use priorities 100 down to 40, third parties default to 0
- Extension points: a new facet implements `FacetInterface`, a new option for an existing facet implements `FilterOptionInterface` and is registered on `RegisterFilterOptionsEvent`
- Token grammar changes belong in `TokenParser`, keep `TokenSerializer` as its inverse
- Modal UI is described declaratively by `getModalConfiguration()`, new field types are added in `Resources/Public/JavaScript/Filter/fields.js` only
- Changing a service constructor signature requires `ddev 14 typo3 cache:flush`, otherwise the stale compiled container throws a `TypeError`

## Development commands

Development runs in DDEV.

- `ddev start` and `ddev composer install` set up the project
- `ddev install 14` (or `13`, `all`) sets up a TYPO3 instance, `ddev launch` opens it
- `ddev 14 typo3 cache:flush` runs TYPO3 commands, `ddev all typo3 database:updateschema` runs them on all instances
- `ddev cgl lint` and `ddev cgl fix` run and fix all linters, `ddev cgl sca` runs PHPStan, `ddev cgl lint:language` validates the XLF files, `ddev cgl analyze` runs the dependency analyser, `ddev cgl migration` runs Rector

## Testing

- `ddev composer test:unit` runs PHPUnit unit tests (`phpunit.xml`)
- `ddev composer test:functional` runs functional tests (`phpunit.functional.xml`), `ddev composer test` runs both suites
- `ddev composer test:coverage` runs both suites with coverage and merges the reports with `phpcov`
- Single file: `ddev exec vendor/bin/phpunit -c phpunit.xml Tests/Unit/Token/TokenParserTest.php`
- `ddev npm ci` then `ddev npm run test:js` runs Vitest with jsdom (`vitest.config.js`), `test:js:coverage` adds coverage. Modules importing `@typo3/*` need a stub under `Tests/JavaScript/Stubs/typo3/`
- E2E: `ddev exec npm ci`, `ddev exec npx playwright install chromium`, then `ddev exec npx playwright test`. It must run inside the container and needs the TYPO3 instance from `ddev install`. `TYPO3_VERSION=13` selects the v13 instance
- Functional tests use SQLite unless `typo3DatabaseDriver` is set in the environment. Both PHPUnit configs fail on warnings and risky tests
- CI: `tests.yml` runs the PHP and TYPO3 versions listed there (PHP 8.6 excluded until version-bumper allows it) with highest and lowest dependencies, plus the Vitest suite. `e2e.yml` runs Playwright per TYPO3 version inside DDEV

Translation files and keys are checked by `ddev composer lint:translations` (`move-elevator/typo3-translation-validator`, validation errors and missing references fail the run, orphans are only reported). The validator is not in `composer.json`: `.github/workflows/translations.yml` calls the reusable translations workflow, which installs it in CI. Locally add it first with `ddev composer config allow-plugins.move-elevator/composer-translation-validator true` and `ddev composer require --dev move-elevator/typo3-translation-validator`, and restore `composer.json` and `composer.lock` afterwards.

## Code style and static analysis

- PHP CS Fixer, PHPStan level 8 (exceptions below the marked line in `Tests/CGL/phpstan.neon` with a comment, the baseline is a last resort), Rector, `composer normalize`, EditorConfig lint (whole repository), language file validation and `composer-dependency-analyser`, all configured in `Tests/CGL/`
- Use `ddev cgl` instead of calling vendor binaries from the repository root
- The `cgl` GitHub workflow runs the checks on pushes to `main` and Renovate branches and on pull requests
- Read the current time from the injected `Context` date aspect (`FavoriteService`, `ActivityTab`). `time()`, `date()` without a timestamp and `new DateTimeImmutable()` without an argument are disallowed in `Classes/` by `konradmichalik/phpstan-typo3-preset`, tests are exempt. Tests that reach this code need `#[FreezeTime('now')]` from `konradmichalik/ttt`, otherwise TYPO3 reports `Undefined global variable $EXEC_TIME`
- `final_public_method_for_abstract_class` is disabled in `Tests/CGL/.php-cs-fixer.php`: subclasses override the getters of the abstract option and tab classes on purpose, see the `finalInAbstractClass` baseline entries
- PHPStan also runs `shipmonk/dead-code-detector` with the TYPO3 entry points from `konradmichalik/phpstan-typo3-dead-code`. Members only called from configuration count as used when `Configuration/` and `ext_localconf.php` are analysed. Public API that nothing in the repository calls gets `@api`
- The `ttt.directGlobalState` rule from `konradmichalik/ttt` reports direct `$GLOBALS` assignments, `putenv()` and `GeneralUtility::setSingletonInstance()`/`addInstance()` in unit tests. Use the matching ttt attribute, such as `#[WithTca]` or `#[WithEnvVar]`. Exceptions are listed in `Tests/CGL/phpstan.neon`
- Exception codes are checked by `konradmichalik/phpstan-exception-codes`: every `throw` needs a code between `1000000000` and `2147483647`, and a code is thrown in one place only

## Git workflow

- Open a pull request that describes the change and ideally references an issue
- Commit format: `<type>: <description>` with type `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` or `ci`
- The type is mandatory on commits and on PR titles. `.github/workflows/pr-labels.yml` turns it into a label and `.github/release.yml` sorts the generated release notes by it: `feat` and `perf` are Improved, `fix` is Fixed, `docs` is Documentation, `chore(deps)` is Dependencies, `refactor`, `test`, `ci` and `chore` are Changed. Other types end up in Other changes. The scope `security` (`fix(security):`) marks a security fix, a `!` (`feat!:`) a breaking change
- A change to behaviour, a setting, a token key or an extension point updates the matching `docs/` chapter in the same pull request. New pages go into an existing chapter, never into a new top-level file
- One commit per logical change, single line message
- No co-author trailers
- Never skip hooks (`--no-verify`)
