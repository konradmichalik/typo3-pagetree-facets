# Extending

Add a criterion the built-in facets do not cover: a single option in an existing facet, or a whole facet of your own.

## Extension points

The smaller one is usually the one you want. The built-ins use the same two paths; there is no private shortcut.

| You want | Implement | Register with |
| --- | --- | --- |
| One more value under an existing token key, such as another checkbox in Page state's `is:` group | `FilterOptionInterface` | `RegisterFilterOptionsEvent` |
| A whole facet with its own token keys and modal UI | `FacetInterface` | `RegisterFacetsEvent` |

[`example_tab`](../Tests/Functional/Fixtures/Extensions/example_tab/README.md) is a minimal extension in this repository that exercises both, commented method by method. Its README walks through the interfaces, the priority semantics and what counts as public API.

## Relation-based facets via `sys_refindex`

The built-in `form:` facet (`Classes/Tab/FormTab.php`) answers "which pages embed form X" without parsing FlexForm XML. It queries TYPO3 core's `sys_refindex`, which core keeps up to date for every relation on save. It then re-verifies the candidate `tt_content` rows through the normal `DeletedRestriction` and `WorkspaceRestriction` guarded query path before turning them into page UIDs.

The mechanism is table-agnostic. It works the same way for a plain FlexForm foreign-key field (a `select` or `group` TCA field pointing at another table, such as Powermail's form selector), where `sys_refindex` records a single `ref_table`/`ref_uid` row. `form:` has extra shapes only because TYPO3 core represents "which form" three ways: an `EXT:` path, a FAL storage path and a bare database UID.

A facet built this way still needs its own `FacetInterface` implementation, since the modal UI and labelling are per record type. The query logic is a candidate for a shared `ContentQueryHelper` method once a second facet needs it, following the repository's extract-after-three-repetitions convention.

## Public API and stability

Since 1.0.0 the public API below follows semantic versioning: breaking changes only in a major release, and changes get a note in the release.

| Public | Purpose |
| --- | --- |
| `FacetInterface`, `RegisterFacetsEvent` | A whole facet, own token keys, own modal UI |
| `FilterOptionInterface`, `RegisterFilterOptionsEvent` | A single value inside an existing vocabulary facet's token key |
| `FilterContext`, `Token` | The value objects passed across both extension points |
| The field-descriptor shape returned by `getModalConfiguration()` | The modal UI of a facet, see below |
| `getIdentifier()` (facets), `getTokenKey()` and `getValue()` (options) | Administrator-facing identifiers, used in `disabledFacets`, `disableFacets`, `disabledOptions`, `disableOptions` and favorites |
| The token grammar | `key:value`, comma-separated OR alternatives, freetext |

Not public, subject to change without notice: `Classes/Service/*`, `Classes/Tab/*`, `Classes/Option/*`, `Classes/EventListener/*`, `Classes/Compatibility/*` and the JavaScript modules under `Resources/Public/JavaScript/`.

### Modal field descriptors

```php
[
    'fields' => [
        [
            'type' => 'checkbox-group', // | 'select' | 'radio-presets' | 'text' | 'user-picker'
            'name' => 'is',             // maps into serialize()/hydrate() state
            'label' => 'Page state',
            'options' => [              // for choice types
                ['value' => 'hidden', 'label' => 'Hidden', 'icon' => 'actions-eye-disabled', 'description' => null],
            ],
        ],
    ],
]
```

`FacetInterface::getModalConfiguration()`'s docblock has the full shape, including `currentUser`, `pinned` and `searchable` (all `user-picker` only).

- The modal asks for the configuration once when it opens and again when the site scope changes. Typing in the token view only calls `hydrate()`, so the shape must not depend on the phrase.
- A `radio-presets` field always gets a neutral first option, labelled "Any time", with an empty value. It clears the field and is never a criterion.
