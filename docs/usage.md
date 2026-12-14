# Usage

Narrow the page tree to the pages that match your criteria, then share or save the filter.

## Filter the tree in the modal

1. Press `Ctrl`/`Cmd`+`Shift`+`L`, or click the filter button next to the tree's search field.
1. Pick criteria in the facets on the left. Each selection appears as a removable chip, and the footer shows how many pages it would match.
1. Click **Apply**.

The tree shows only the matching pages and the rootline leading to them. The filter button shows how many criteria are active. Every facet and its token keys: [Reference](reference.md).

## Filter by typing tokens

Type tokens into the page tree's search field:

```text
doktype:1 is:empty
```

The tree narrows the same way as with the modal. Syntax: [Token syntax](reference.md#token-syntax).

In the modal, the **Text** button swaps the freetext field for the whole phrase, kept in two-way sync with the form; while it is on, the row under the field shows a short syntax reference instead of the criteria chips. Editing the form re-serialises the phrase, so tokens the form cannot represent survive only while you stay in the field.

## Share a filter

1. Open the modal with at least one criterion picked.
1. Click **Copy link** at the end of the criteria row, next to **Save current filter**.
1. Send the link.

The link opens the same backend view with the filter applied. It carries the phrase as currently configured in the modal, even if not applied yet. The phrase is resolved for the person who opens it: a criterion on a table they may not read or on an option disabled for them matches nothing, and keys of facets disabled for them are ignored, see [Token syntax](reference.md#token-syntax).

## Save a filter as a favorite

1. Open the modal with the criteria you want to keep.
1. Click **Save current filter** (star icon), enter a name and press `Enter`.
1. To use it later, open the **Favorites** tab at the top of the modal navigation, click the favorite and then **Apply**.

- Favorites are personal and stored in your backend user settings.
- An empty name falls back to the phrase; saving a phrase that already exists renames that favorite.
- You can keep 50 favorites; past that, the oldest is dropped.
- The × button removes a favorite without confirmation.

## Keep the filter across a reload

1. Ask an administrator to enable [`persistFilter`](configuration.md#persistfilter).
1. Filter the tree as usual.

The filter survives a reload or module switch until you log out or clear the search field. A shared link takes precedence over the stored filter.
