# Background

What the filter is for, where its limits are, and how TYPO3 v13 differs from v14.

## Not the global search

This is not the global backend search (the toolbar magnifier, <kbd>Cmd</kbd>/<kbd>Ctrl</kbd>+<kbd>K</kbd>). That one finds individual records, pages and modules and jumps to them. This extension narrows the **page tree** to the pages matching structured criteria: use the toolbar search to locate one thing, this to reshape the tree.

## Known limitations

### Scopes are a post-filter

`site:<identifier>` and `under:<uid>` do not restrict the query up front. They filter the already-matched UID set by resolving each page's rootline, which avoids materialising a whole site or subtree and is cheap for the narrow result sets a token filter normally produces.

A very broad single criterion combined only with a scope (for example `is:empty site:main` on an installation with thousands of empty pages) resolves one rootline per matched page. Pair it with a narrower criterion if it ever feels slow.

### A phrase applies at most 25 criteria

Every criterion costs at least one query, so criteria beyond the 25th are ignored, the way unknown tokens are. Resolution also stops at the first criterion without any match: the result is empty then, whatever follows.

### The tree shows at most 30,000 matches, 15,000 in a workspace

The core binds the matching UIDs as one array parameter, and the statement fails once the placeholder limit of the database is exceeded. A broader result is cut to the ceiling, and the live count in the modal reads "30000+" ("15000+" in a workspace). Narrow the filter to see the rest.

The ceiling applies to the installation-wide matches, before the core drops the pages outside a user's web mounts. So an editor with restricted mounts can hit it on matches that are not theirs.

### `layout:` matches the page's own layout, not the effective one

A page that leaves `backend_layout` empty and only inherits a parent's `backend_layout_next_level` is not a match. Resolving inheritance would mean walking the rootline for every candidate page, which does not scale on large trees.

`backend_layout_next_level` has no token of its own: "what this page uses" and "what this page hands down" are separate questions, and one token answering both would make a hit ambiguous.

The layouts offered in the modal are collected from every site root (plus the global level) and deduplicated. Layouts defined only in the page TSconfig of a *subtree* below a site root do not appear as options, but the token still matches them if you type it.

`pagelayout:` is the same facet's second criterion and matches the frontend layout field (`pages.layout`). Its `0` ("Default") is the column default and therefore offered as no checkbox, though `pagelayout:0` still resolves if typed.

### Page permissions are enforced by the core

Facets resolve page UIDs installation-wide. The core page tree then intersects that set with the backend user's `PAGE_SHOW` permission clause and mount points, so the tree never reveals pages the user may not see.

### Freetext with a token is resolved by this extension

Pure freetext (no `key:` prefix) is handed to the core unchanged, so it keeps the full core behaviour: title and `nav_title`, translated titles and frontend URI resolution.

Once a freetext word shares the phrase with a keyed token (for example `doktype:1 home`), the extension resolves it itself so it can intersect it with the other criteria: a `LIKE` across all searchable `pages` fields plus a numeric UID match. That set is broader than the core's title search but does **not** cover translated titles or `http(s)://` frontend URIs; search for those on their own, without a token.

## TYPO3 v13 differences

The extension supports v13 and v14 from one code base, but the two reach the page tree through different core APIs. v14's `BeforePageTreeIsFilteredEvent` does not exist in v13, so there a request middleware (`Compatibility\V13\PageTreeFilterMiddleware`) rewrites the tree's search phrase into the resolved page UIDs before `TreeController` sees it. Criteria resolution is the same engine on both, but four details differ.

### The core title search still runs, at a cost

`PageTreeRepository::fetchFilteredTree()` ORs the UID list with a `title`/`nav_title` `LIKE` and offers no way to drop it. On v14 the event lets the extension neutralise that term, making the filter an exact `uid IN (…)`.

On v13 the extension keeps the `LIKE` from widening the result by appending a sentinel to the rewritten phrase: it contributes no UID but makes the pattern one no page title can contain. What remains is the cost. A broad criterion on a large installation produces a pattern as long as its own result list, which the database evaluates against every row the `uid IN (…)` branch did not already satisfy. Pair a broad criterion with a narrower one if it ever feels slow; v14 does not have this cost.

### Unmarked pages get a trailing `"; "` in their tooltip

A filtered tree renders the hits plus the rootline leading to them, and the orange stripe tells the two apart. v13's tree lets any node without labels of its own inherit its parent's, with no opt-out (`Label::$inheritByChildren` only exists from v14 on), which would put the stripe on every rendered descendant of a hit.

The extension prevents that by giving unmarked nodes a transparent placeholder label while a facet filter is active. The core joins label texts into the node tooltip unconditionally, hence the trailing separator.

### The empty-result notice does not appear

The notice ("No pages match the current filter.") is driven by two events the tree component dispatches once a filter finishes, `typo3:tree:filter-applied` and `typo3:tree:filter-reset`. Both were added to the core tree in v14, so v13's tree never fires them.

v13 applies a filter through a reactive Lit property instead, with no completion signal to hook into short of watching the tree's internal component state, the kind of DOM coupling the extension avoids everywhere else. `BackendAssetsListener::isEmptyResultNoticeEnabled()` therefore turns the feature off on v13; `Tests/Playwright/tests/empty-result.spec.ts` is skipped on v13 for the same reason.

### A workspace-only new or moved page can be missing

`fetchFilteredTree()`'s third workspace OR-branch (a record that exists only inside the current workspace, with no live counterpart) compares `uid` against the *raw, whole* search string cast to an integer, not against the parsed per-part UID list its other two branches use. The middleware always appends `NO_MATCH_SENTINEL` to that string, which keeps the core's `LIKE` from over-matching but also means the string is never a bare integer, so this branch never fires through this extension.

The result: filtering in a non-live workspace silently omits a matched page that was newly created or moved *only* in that workspace and has no live version yet. Fixing this would need the resolved UIDs kept separate from the string handed to `fetchFilteredTree()`, which the string-rewrite approach (see the middleware's class docblock) cannot do without the XCLASS or query rebuild it was written to avoid.
