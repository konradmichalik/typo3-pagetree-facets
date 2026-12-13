<div align="center">

![Extension icon](Resources/Public/Icons/Extension.png)

# TYPO3 extension `typo3_pagetree_facets`

[![Latest Stable Version](https://typo3-badges.dev/badge/typo3_pagetree_facets/version/shields.svg)](https://extensions.typo3.org/extension/typo3_pagetree_facets)
[![Supported TYPO3 versions](https://typo3-badges.dev/badge/typo3_pagetree_facets/typo3/shields.svg)](https://extensions.typo3.org/extension/typo3_pagetree_facets)
[![Supported PHP Versions](https://img.shields.io/packagist/dependency-v/konradmichalik/typo3-pagetree-facets/php?logo=php)](https://packagist.org/packages/konradmichalik/typo3-pagetree-facets)
[![Coverage](https://coveralls.io/repos/github/konradmichalik/typo3-pagetree-facets/badge.svg?branch=main)](https://coveralls.io/github/konradmichalik/typo3-pagetree-facets)
[![CGL](https://img.shields.io/github/actions/workflow/status/konradmichalik/typo3-pagetree-facets/cgl.yml?label=cgl&logo=github)](https://github.com/konradmichalik/typo3-pagetree-facets/actions/workflows/cgl.yml)
[![Tests](https://img.shields.io/github/actions/workflow/status/konradmichalik/typo3-pagetree-facets/tests.yml?label=tests&logo=github)](https://github.com/konradmichalik/typo3-pagetree-facets/actions/workflows/tests.yml)
[![License](https://poser.pugx.org/konradmichalik/typo3-pagetree-facets/license)](LICENSE.md)

</div>

This extension turns the TYPO3 backend page tree into a faceted filter. Instead
of scrolling through a large tree, you narrow it down to exactly the pages you
care about: by content type, page state, records, activity, translations or SEO.

Filters are compact tokens that you can type into the tree's existing search
field or assemble in a guided modal, and the whole feature is extensible through
a public facet API.

<div align="center">

![Filter modal](.github/assets/filter-modal.png)

</div>

Ever scrolled an entire page tree looking for the one page with that content
element on it? Or the handful of empty pages nobody ever cleaned up? The core
search only matches page titles and UIDs, so it can't answer either question.
This extension can, right in the same tree you already know.

## ✨ Features

- **Filterable page tree**: type [tokens](docs/usage.md#filter-by-typing-tokens) into the tree's search field, or open a [guided modal](docs/usage.md#filter-the-tree-in-the-modal) with <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>
- **Nine built-in [filter facets](docs/reference.md)** (SEO requires EXT:seo, Forms requires EXT:form): content elements, records, activity, page type, layouts, page state, translations, SEO and forms, plus `site:` / `under:` scope tokens
- **[Sharable links](docs/usage.md#share-a-filter), [session persistence](docs/usage.md#keep-the-filter-across-a-reload) and [favorites](docs/usage.md#save-a-filter-as-a-favorite)**: hand a filter to a colleague, keep it across a reload, or save it under a name
- **Live match count**: see how many pages a selection would match before applying, right in the filter modal (opt-out via [`livePreviewCount`](docs/configuration.md#livepreviewcount))
- **[Extensible](docs/extending.md)**: add a single option to an existing facet, or a whole facet of your own
- **Per-user/group control**: disable facets installation-wide or via [User TSconfig](docs/configuration.md#tx_typo3pagetreefacetsdisablefacets)
- **Raw query escape hatch** ([`raw:`](docs/reference.md#raw), opt-in): match arbitrary `field=value` conditions against any TCA table the user may already read

## 🔥 Installation

### Requirements

- TYPO3 13.4 LTS or 14.3.6+
- PHP 8.2, 8.3, 8.4, 8.5, or 8.6

### Composer

[![Packagist](https://img.shields.io/packagist/v/konradmichalik/typo3-pagetree-facets?label=version&logo=packagist)](https://packagist.org/packages/konradmichalik/typo3-pagetree-facets)
[![Packagist Downloads](https://img.shields.io/packagist/dt/konradmichalik/typo3-pagetree-facets?color=brightgreen)](https://packagist.org/packages/konradmichalik/typo3-pagetree-facets)

```bash
composer require konradmichalik/typo3-pagetree-facets
```

### TER

[![TER downloads](https://typo3-badges.dev/badge/typo3_pagetree_facets/downloads/shields.svg)](https://extensions.typo3.org/extension/typo3_pagetree_facets)

Download the zip file from [TYPO3 extension repository (TER)](https://extensions.typo3.org/extension/typo3_pagetree_facets).

## 🚀 Quick start

Press <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>, or use the filter button next to the tree's search field, and pick criteria. Each selection appears as a removable chip, and the footer shows how many pages match before you apply.

![How the filter modal works](.github/assets/screencast.gif)

Prefer typing? Every filter is a token phrase for the tree's search field, such as `doktype:1 is:empty`. See [Usage](docs/usage.md).

## 📚 Documentation

| Chapter | What's inside |
| --- | --- |
| [Usage](docs/usage.md) | Filter in the modal or by tokens, share a filter, save favorites, keep the filter across a reload |
| [Configuration](docs/configuration.md) | Extension settings and the User TSconfig keys per user or group |
| [Reference](docs/reference.md) | Token syntax and every token key of the built-in facets, scope tokens |
| [Extending](docs/extending.md) | The two extension points, the `example_tab` fixture, the public API |
| [Background](docs/background.md) | Not the global search, known limitations, TYPO3 v13 differences |

## 🧑‍💻 Contributing

Please have a look at [`CONTRIBUTING.md`](CONTRIBUTING.md).

## 💎 Credits

This project is inspired by the great [pagetreefilter](https://github.com/christophlehmann/pagetreefilter) extension.

## ⭐ License

This project is licensed under [GNU General Public License 2.0 (or later)](LICENSE.md).
