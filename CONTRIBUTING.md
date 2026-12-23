# Contributing

Thank you for considering contributing to this project! Every contribution is welcome and helps improve the quality of the project. To ensure a smooth process and maintain high code quality, please follow the steps below.

## Requirements

- [DDEV](https://ddev.readthedocs.io/en/stable/)

## Preparation

```bash
# Clone repository
git clone https://github.com/konradmichalik/typo3-pagetree-facets.git
cd typo3-pagetree-facets

# Start the project with DDEV
ddev start

# Install dependencies
ddev composer install
```

## Run linters

```bash
# All linters
ddev composer cgl lint

# Specific linters
ddev composer cgl lint:composer
ddev composer cgl lint:editorconfig
ddev composer cgl lint:language
ddev composer cgl lint:php

# Fix all CGL issues
ddev composer cgl fix

# Fix specific CGL issues
ddev composer cgl fix:composer
ddev composer cgl fix:editorconfig
ddev composer cgl fix:php
```

## Run static code analysis

```bash
# All static code analyzers
ddev composer cgl sca

# Specific static code analyzers
ddev composer cgl sca:php

# Composer dependency analysis
ddev composer cgl analyze
```

## Run migrations

```bash
# Rector, dry run first
ddev composer cgl migration:rector -- --dry-run
ddev composer cgl migration
```

## Run tests

The test suite has three layers: PHPUnit (unit and functional), Vitest (JavaScript
unit tests, jsdom), and Playwright (end-to-end, against a running ddev instance).

```bash
# Unit tests
ddev composer test:unit

# Functional tests
ddev composer test:functional

# Full suite with code coverage (pcov)
ddev composer test:coverage
```

```bash
# JavaScript unit tests
ddev npm ci                      # first time only
ddev npm run test:js
ddev npm run test:js:coverage
```

End-to-end tests need the TYPO3 instance from the section below and must run
**inside** the container:

```bash
ddev exec npm ci                                     # first time only
ddev exec sudo npx playwright install-deps chromium  # after every container rebuild
ddev exec npx playwright install chromium            # after every container rebuild
ddev exec npx playwright test                        # whole E2E suite (against v14)
ddev exec npx playwright test Tests/Playwright/tests/toolbar.spec.ts
ddev exec env TYPO3_VERSION=13 npx playwright test    # against the v13 instance
```

Chromium and its system libraries are installed into the container's own
filesystem rather than a mounted volume, so `ddev restart` discards them and both
steps have to be repeated. The symptom is
`browserType.launch: Executable doesn't exist`. Adding the libraries to
`webimage_extra_packages` in `.ddev/config.yaml` would make them survive, at the
cost of installing them for everyone who never runs the E2E suite.

## Check translations

CI runs `composer lint:translations` and installs the validator itself. To run it locally, install it temporarily and do not commit the change to `composer.json` and `composer.lock`:

```bash
ddev composer config allow-plugins.move-elevator/composer-translation-validator true
ddev composer require --dev move-elevator/typo3-translation-validator
ddev composer lint:translations
```

## TYPO3 Setup

For testing the extension, you need to set up the TYPO3 instances.

```bash
# Install all TYPO3 versions, which are supported by the extension
ddev install all

# Or install specific TYPO3 versions
ddev install 13
ddev install 14

# Open the overview page
ddev launch

# Run TYPO3 specific commands
ddev 14 typo3 cache:flush
ddev all typo3 database:updateschema
```

## Design rules

Every change to the filter modal follows the binding design rules. A change that breaks one updates the rule in the same pull request.

| Page | What's inside |
| --- | --- |
| [Design rules](docs/development/design-rules.md) | Principles, colour, typography, layout, accessibility, copy and the pull request checklist for the modal |
| [Screen designs](docs/development/screens.md) | The reference boards behind the rules |

## Submit a pull request

1. Create a feature branch from `main`.
1. Make your changes and ensure all linters and tests pass.
1. Use descriptive commit messages following the conventional commits format: `<type>: <description>` (e.g. `feat: add a slug facet`, `fix: keep scope tokens in favorites`).
1. **Open a pull request** and describe your changes. Ideally, it references an issue that explains the problem you are addressing.

When behaviour changes, update the affected [documentation](docs/README.md) in the same pull request.

All mentioned code quality tools run automatically on every pull request, see the [workflows](.github/workflows).
