# Configuration

Extension settings apply installation-wide; the User TSconfig keys narrow them per backend user or group.

The extension settings are in `Admin Tools > Settings > Extension Configuration > typo3_pagetree_facets`.

| Setting | Type | Default | Effect |
| --- | --- | --- | --- |
| [`adminOnly`](#adminonly) | boolean | `0` | Only administrators can filter |
| [`disabledFacets`](#disabledfacets) | string | empty | Facets disabled installation-wide |
| [`disabledOptions`](#disabledoptions) | string | empty | Single options disabled installation-wide |
| [`persistFilter`](#persistfilter) | boolean | `0` | Keep a user's filter for the session |
| [`emptyResultNotice`](#emptyresultnotice) | boolean | `1` | Hint below the tree when nothing matches |
| [`livePreviewCount`](#livepreviewcount) | boolean | `1` | Live match count in the modal footer |
| [`enableRawQueryTab`](#enablerawquerytab) | boolean | `0` | Enable the `raw:` token |

| User TSconfig | Effect |
| --- | --- |
| [`tx_typo3pagetreefacets.disable`](#tx_typo3pagetreefacetsdisable) | Disable the extension for a user or group |
| [`tx_typo3pagetreefacets.disableFacets`](#tx_typo3pagetreefacetsdisablefacets) | Disable facets for a user or group |
| [`tx_typo3pagetreefacets.disableOptions`](#tx_typo3pagetreefacetsdisableoptions) | Disable single options for a user or group |

## `adminOnly`

Only administrators can use the filter modal and tokens.

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['adminOnly'] = '1';
```

## `disabledFacets`

Comma-separated list of built-in facet identifiers to disable installation-wide: `records`, `ce`, `activity`, `doktype`, `layout`, `state`, `translations`, `form`, `seo`, `raw`. `raw` is only registered when [`enableRawQueryTab`](#enablerawquerytab) is on, `form` and `seo` only when EXT:form and EXT:seo are loaded.

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['disabledFacets'] = 'seo, translations';
```

Disabling a facet also makes its token keys unknown to the filter engine, so the restriction cannot be bypassed by typing the token into the search field.

## `disabledOptions`

Comma-separated list of `tokenKey:value` pairs that disables a single option installation-wide, without disabling its facet.

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['disabledOptions'] = 'is:editlocked, seo:nofollow';
```

## `persistFilter`

Remember each backend user's current page tree filter for their session, so it survives a reload or module switch. It is cleared on logout.

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['persistFilter'] = '1';
```

## `emptyResultNotice`

Show a hint below the page tree when a filter matches nothing, offering to adjust or reset it. It does not appear on TYPO3 v13, see [TYPO3 v13 differences](background.md#typo3-v13-differences).

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['emptyResultNotice'] = '0';
```

## `livePreviewCount`

Show a live count of matching pages in the filter modal's footer while criteria are picked, before "Apply".

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['livePreviewCount'] = '0';
```

## `enableRawQueryTab`

Enable the [`raw:`](reference.md#raw) power-user token. It matches any field on a table the current backend user can already select records from, so review table permissions before enabling it.

```php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['typo3_pagetree_facets']['enableRawQueryTab'] = '1';
```

## `tx_typo3pagetreefacets.disable`

Disable the extension entirely for a backend user or group.

```typoscript
tx_typo3pagetreefacets.disable = 1
```

## `tx_typo3pagetreefacets.disableFacets`

Disable individual facets for a backend user or group. Merged with [`disabledFacets`](#disabledfacets).

```typoscript
tx_typo3pagetreefacets.disableFacets = seo, translations
```

> [!NOTE]
> The Activity facet's "Edited by" and "Created by" picker searches backend user names only for users with `be_users` among their allowed tables (*Tables (listing)*, `tables_select`), which admins always have. `be_users` is an admin-only table in TYPO3 core, so editors usually get just the "Me" entry and no search; a group that carries the grant lets its editors list all account names. Filtering by a known uid, such as `by:3`, works without it, and `disableFacets = activity` hides the picker entirely.

## `tx_typo3pagetreefacets.disableOptions`

Disable individual options for a backend user or group. Merged with [`disabledOptions`](#disabledoptions).

```typoscript
tx_typo3pagetreefacets.disableOptions = is:hidden
```
