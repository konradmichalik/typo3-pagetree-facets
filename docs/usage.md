# Usage

Narrow the page tree to the pages that match your criteria, then share or save the filter.

## Filter the tree in the modal

1. Press <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>, or click the filter button next to the tree's search field.
1. Pick criteria in the facets on the left. Each selection appears as a removable chip, and the footer shows how many pages it would match.
1. Click **Apply**.

The tree shows only the matching pages and the rootline leading to them. The filter button shows how many criteria are active. Every facet and its token keys: [Reference](reference.md).

## Filter by typing tokens

1. Type tokens into the page tree's search field:

    ```text
    doktype:1 is:empty
    ```

The tree narrows the same way as with the modal. In the modal, the **Text** button swaps the freetext field for the whole phrase, kept in two-way sync with the form; while it is on, the row under the field shows a short syntax reference instead of the criteria chips. Editing the form re-serialises the phrase, so tokens the form cannot represent survive only while you stay in the field. Syntax: [Token syntax](reference.md#token-syntax).

## Share a filter

1. Open the modal with at least one criterion picked.
1. Click **Copy link** in the modal header.
1. Send the link.

The link opens the same backend view with the filter applied. It carries the phrase as currently configured in the modal, even if not applied yet. The phrase is resolved for the person who opens it: tables they may not read and facets disabled for them are skipped.

## Save a filter as a favorite

1. Open the modal with the criteria you want to keep.
1. Click **Save current filter** (star icon), enter a name and press <kbd>Enter</kbd>.
1. To use it later, open the **Favorites** tab at the top of the modal navigation, click the favorite and then **Apply**.

Favorites are personal and stored in your backend user settings. An empty name falls back to the phrase; saving a phrase that already exists renames that favorite. You can keep 50 favorites; past that, the oldest is dropped. The × button removes a favorite without confirmation.

## Keep the filter across a reload

1. Ask an administrator to enable [`persistFilter`](configuration.md#persistfilter).
1. Filter the tree as usual.

The filter survives a reload or module switch until you log out or clear the search field. A shared link takes precedence over the stored filter.
