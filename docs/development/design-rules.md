[Contributing](../../CONTRIBUTING.md) › Design rules

# Design rules

These rules describe the filter modal as it is built and are binding for every change to it. When a change needs to break one, change the rule here in the same pull request and say why.

The design canvas behind them is listed in [screens.md](screens.md).

## Principles

1. **Part of the backend, not a guest in it.** Core colours, core buttons, core modal chrome. Nothing has to be learnt that the backend does not already teach.
1. **Every result is a set of pages.** Labels, help and empty states never speak of records or elements.
1. **Pick first, apply once.** Picking never changes the tree. Apply is the only way to apply a selection, and the footer says when one is pending.
1. **No extra query for decoration.** The live count and the user search are the only requests the modal sends after it opens.
1. **Keep it simple.** A new control has to replace something or solve a reported problem. Polish that adds a second way to do the same thing is not built.

## Platform constraints

Facts of the TYPO3 Modal API in v13.4 and v14.3. A design that needs more than this is not built.

| Part | What we control |
| --- | --- |
| Header | Only the title string. The brand icon is prepended into `.t3js-modal-title`, nothing else goes there |
| Body | Everything, it is our own DOM inside `Modal.advanced({ content })` |
| Footer buttons | Text, icon, `btnClass` and `name`. The label stays static, core owns the button content |
| Footer status | Our own element, prepended into `.t3js-modal-footer` once the modal is shown |
| Size | `Modal.sizes.large` |

## Colour

All colours come from core CSS variables that exist in v13 and v14 and switch between light and dark on their own. The stylesheet defines no literal colours and no dark mode block.

| Use | Variable |
| --- | --- |
| Text | `--typo3-text-color-base` |
| Secondary text, group headings | `--typo3-text-color-variant` |
| Borders | `--typo3-component-border-color` |
| Hover | `--typo3-component-hover-bg` |
| Focus ring | `--typo3-component-focus-color` |
| Selected item, chip | `--typo3-state-primary-bg` mixed to 16% (26% for the count badge) with the base text colour |
| No matching pages | `--typo3-text-color-warning` on the count |

- Selected items keep the base text colour. They are told apart by the tint, and the active facet additionally by a 3px start border that survives forced-colors mode.
- Status is never colour alone: the count always comes with words.
- Icons come from the core icon registry (`decorativeIcon()`), never inline SVG or emoji.

## Typography

- Text uses `--typo3-font-size`, meta (group headings, counts in the navigation) uses `--typo3-font-size-small`. The panel heading is the only larger size (0.875rem).
- No pixel sizes of our own and nothing below the small core size.
- Monospace only for tokens.

## Layout

- **Search row:** the page title or UID field with the **Text** button glued to its trailing edge, the site select when there is more than one site, then the help toggle.
- **Scope row:** the page scope checkbox, only when a page is open. No row stands empty.
- **Criteria row:** one chip per picked value, the free text included as `Page title or UID: <text>`. Each chip has a × whose accessible name names the criterion. With nothing picked, the row shows one fixed hint instead. In text mode it shows the syntax reference, because the phrase already lists every criterion. `Copy link` and `Save current filter` sit at the end of this row once something is picked, and the favorite name form takes their place while open.
- **Navigation:** the criterion search (`Find a criterion`, `Esc` clears it), favorites, then the facets in priority order under their group headings. A facet without options is disabled and says why in a `title` tooltip. The reason is also part of the item's accessible name, so screen readers announce it.
- **Footer:** the status on the left, holding the live count and the pending notice. The buttons on the right, primary action last as in core.

## Panels

- **Multiple choice is a checkbox,** not a switch. A switch promises an immediate effect, and nothing here takes effect before Apply.
- **Single choice is a radio group with a neutral first option** such as `Any time`. Its value is empty and it is never a criterion.
- A preset says what it matches for its own field. `Created` presets never reuse the `Last updated` wording.
- Third-party facets get all of this from `getModalConfiguration()`. A new field type is added in `Resources/Public/JavaScript/Filter/fields.js` only.

## User picker

- A search starts at two characters, 300 ms after the last key, and returns at most 20 users.
- Too short and no match are told in a status line below the field, not by an empty list.
- Disabled accounts stay in the list with an `Account disabled` badge, because pages they edited are still found.

## Leaving with a pending selection

- Closing with a selection that is not applied asks once, in a core `Modal.confirm` with `SeverityEnum.warning`.
- Buttons: `Keep editing`, `Discard selection`, `Apply and close`. Only the last one is primary.

## Performance

- The live count is the only request that follows a change: one request, debounced by 350 ms, behind the `livePreviewCount` setting.
- No count per option or per criterion. Each would be a full filter run ([background.md](../background.md#a-phrase-applies-at-most-25-criteria)).
- Options, empty facets and search matches are derived in the browser from the configuration loaded on open.

## Accessibility

WCAG 2.2 AA.

| Criterion | Rule |
| --- | --- |
| 1.4.3 Text contrast | 4.5:1 for all text including meta and placeholders, light and dark |
| 1.4.11 Non-text contrast | 3:1 for control borders, checkboxes and focus |
| 2.1.1 Keyboard | Every action works without a pointer. Arrow keys, Home and End move through the navigation |
| 2.4.7 Focus | Core's focus ring everywhere |
| 2.5.8 Target size | Nothing interactive below 24px, the × on a chip included |
| 4.1.2 Name, role | Icon-only buttons have an `aria-label`, visible text is not repeated in one |
| 4.1.3 Status messages | The count and the user status are polite live regions. A live region stays in the DOM and collapses when empty, it is never toggled with `hidden` |

## Motion

Motion is added only inside `prefers-reduced-motion: no-preference`. The count placeholder pulse is the only animation. Hover colours fade in 120 ms, which moves nothing.

## Copy

- English in `locallang.xlf`, German in `de.locallang.xlf`, unit ids in sync. Labels shipped to the client start with `pagetreeFacets.modal.`.
- Sentence case for labels and buttons.
- Fixed names: Filter page tree; Page title or UID; Text; Find a criterion; Favorites; Copy link; Any time; Reset; Cancel; Apply; Keep editing; Discard selection; Apply and close.

## Pull request checklist

- [ ] Colours and font sizes come from core variables
- [ ] No new request beyond the live count and the user search
- [ ] Multiple choice is a checkbox, single choice has its neutral first option
- [ ] Nothing in the header beyond the title, nothing dynamic in a footer button label
- [ ] Light, dark and reduced motion checked in v13 and v14, screenshot in the PR
- [ ] A rule that changed is updated in this file
