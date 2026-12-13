# Reference

The token grammar and every token key of the built-in facets. Each H2 is a facet, named by the identifier that [`disabledFacets`](configuration.md#disabledfacets) takes.

## Token syntax

```text
doktype:1 is:empty                # standard pages without content
table:tx_news_domain_model_news   # pages containing news records
ce:uploads updated:<30d           # pages with an uploads CE, touched in the last 30 days
seo:missing-description           # indexable pages without meta description
```

| Rule | Behaviour |
| --- | --- |
| `key:value` | Keys are case-insensitive (`DOKTYPE:1` works). Option values of `is:` and `seo:` are case-sensitive |
| Whitespace | AND between criteria |
| Comma | OR within one criterion (`doktype:1,4`), except for `text:` and `raw:`, which keep the value as typed |
| `key:"two words"` | Double quotes for values with spaces |
| Freetext | Words without `key:` match like the core title and UID search. Combined with a token, see [Freetext with a token](background.md#freetext-with-a-token-is-resolved-by-this-extension) |
| Unknown key | Ignored, including keys of disabled facets |
| Known key, invalid value | Matches nothing, so the whole result is empty (`doktype:abc`, `updated:30d`) |
| Negation | Not supported |
| Limit | At most 25 criteria per phrase, see [Known limitations](background.md#a-phrase-applies-at-most-25-criteria) |

Every criterion resolves to **pages**, whatever it matches on. `ce:uploads` does not list content elements; it narrows the tree to the pages they live on. Only deleted records and other workspaces are left out, hidden records count.

## `ce`

Content elements.

| Key | Values | Example |
| --- | --- | --- |
| `ce:` | `tt_content.CType` values, plugins included. The modal lists the CTypes the user may use | `ce:text,textmedia` |

## `records`

Any record stored on the page.

| Key | Values | Example |
| --- | --- | --- |
| `table:` | TCA table names. A page matches when it holds a record of that table. Tables without `tables_select` permission are skipped | `table:tx_news_domain_model_news` |
| `record:` | `<table>:<uid>`, the page that holds this record | `record:tt_content:123` |
| `text:` | Text searched in the string fields of `tt_content` only, at most 10,000 rows | `text:"opening hours"` |

## `activity`

When the page changed and who touched it. Only the first value of a comma list is used.

| Key | Values | Example |
| --- | --- | --- |
| `updated:` | `<N` changed within, `>N` not changed for N days (`d`), months of 30 days (`m`) or years of 365 days (`y`). Counts the page and its content elements | `updated:<30d` |
| `created:` | Same syntax, the page's creation date | `created:>1y` |
| `by:` | A backend user uid or `me`: pages that user edited (history of the page record, not of its content) | `by:me` |
| `createdby:` | Same values: pages that user created | `createdby:3` |

## `doktype`

| Key | Values | Example |
| --- | --- | --- |
| `doktype:` | Page type numbers. The modal lists the types the user may select | `doktype:1,4` |

## `layout`

The layout set on the page itself, see [Known limitations](background.md#layout-matches-the-pages-own-layout-not-the-effective-one).

| Key | Values | Example |
| --- | --- | --- |
| `layout:` | `pages.backend_layout`: a backend layout record uid, `pagets__<key>`, or `-1` for none | `layout:pagets__default` |
| `pagelayout:` | `pages.layout`: `0` to `3` out of the box, plus project TCA items | `pagelayout:1` |

## `state`

| Key | Value | Matches pages that are |
| --- | --- | --- |
| `is:` | `empty` | without content elements and `content_from_pid`. Link, shortcut, mount point, menu separator, folder and recycler types are never empty |
| | `hidden` | hidden |
| | `hidden-in-menu` | hidden in menus (`nav_hide`) |
| | `restricted` | restricted to frontend groups, or `extendToSubpages` is set |
| | `timed` | given a start or end time |
| | `editlocked` | edit-locked |

```text
is:hidden,timed
```

## `translations`

| Key | Values | Example |
| --- | --- | --- |
| `untranslated:` | `sys_language_uid` values, not ISO codes. A comma list matches pages missing in any of them | `untranslated:1,2` |
| `translated:` | Same values, pages translated into them | `translated:1` |

## `form`

Requires EXT:form.

| Key | Values | Example |
| --- | --- | --- |
| `form:` | A form persistence identifier: an `EXT:` path, a FAL `<storage>:<path>`, or a form definition uid (TYPO3 v14 database storage) | `form:1:/form_definitions/contact.form.yaml` |

## `seo`

Requires EXT:seo.

| Key | Value | Matches pages that are |
| --- | --- | --- |
| `seo:` | `noindex` | set to `noindex` |
| | `nofollow` | set to `nofollow` |
| | `missing-description` | indexable but without a meta description |

## `raw`

Off by default, see [`enableRawQueryTab`](configuration.md#enablerawquerytab).

```text
raw:tt_content|CType=image|hidden=0
raw:tt_content|header=*News*
raw:tt_content|uid=201
```

`raw:<table>|<field>=<value>|...` ANDs its conditions. A leading or trailing `*` makes a `LIKE` match. Field names are checked against the table's TCA `columns` plus `uid`; unknown fields are dropped rather than matched. The user needs `tables_select` on the table.

## Scope tokens

`site:` and `under:` are not facets: they restrict any criterion to one site or subtree, cannot be disabled and do not count towards the 25 criteria.

| Key | Values | Example |
| --- | --- | --- |
| `site:` | A site identifier. An unknown one is ignored | `site:main doktype:1` |
| `under:` | A page uid: that page and everything below it | `under:42 is:hidden` |
