/**
 * This file is part of the "typo3_pagetree_facets" TYPO3 CMS extension.
 *
 * (c) 2026 Konrad Michalik <hej@konradmichalik.dev>
 */
import Modal from '@typo3/backend/modal.js';
import Notification from '@typo3/backend/notification.js';
import { SeverityEnum } from '@typo3/backend/enum/severity.js';
import AjaxRequest from '@typo3/core/ajax/ajax-request.js';
import { addFavorite, buildSaveFavoriteForm, favoriteRows, removeFavorite } from '@konradmichalik/pagetree-facets/Filter/favorites.js';
import { clearChoice, renderField } from '@konradmichalik/pagetree-facets/Filter/fields.js';
import { findFilterMatches } from '@konradmichalik/pagetree-facets/Filter/filter-search.js';
import { clearable, decorativeIcon } from '@konradmichalik/pagetree-facets/Filter/form-controls.js';
import { renderHelp, renderHelpToggle, renderHint } from '@konradmichalik/pagetree-facets/Filter/guidance.js';
import { buildFilterSearchInput, renderSearchResults } from '@konradmichalik/pagetree-facets/Filter/search-results.js';
import { distinctFields, fieldNameCounts } from '@konradmichalik/pagetree-facets/Filter/tab-fields.js';
import { closeOpenUserDropdowns } from '@konradmichalik/pagetree-facets/Filter/user-picker.js';

/**
 * The filter modal: stateless UI over the canonical token string. On open,
 * the current tree filter phrase is hydrated into every tab (server side);
 * "apply" serializes the modal state back into the phrase.
 *
 * Navigation is vertical from day one (Settings-module pattern) so it scales
 * to 15+ tabs once third parties register theirs. Tabs with active criteria
 * show a badge dot in the nav; grouped tabs render under section headers.
 */
class FacetsModal {
  #modal = null;
  #configuration = null;
  #activeTab = null;
  #onApply = null;
  #chips = null;
  #hint = null;
  #active = null;
  #utility = null;
  #actions = null;
  #applyButton = null;
  #resetButton = null;
  #baselineState = null;
  // Shown while the selection differs from what the tree is actually filtered
  // by. Injected into the modal's own footer, so it lives outside our content
  // DOM - see the call site in open() for why that is safe.
  #pendingNotice = null;
  // One-shot escape hatch for the close guard: the apply paths close the modal
  // themselves while the state still counts as dirty (see #apply).
  #skipCloseGuard = false;
  // Token view: the raw phrase becomes editable in the top bar and stays in
  // two-way sync with the (still editable) form. #currentPhrase is the phrase
  // already applied to the tree - the Apply baseline this mode diffs against,
  // since the form-state baseline no longer describes what is authoritative.
  #tokenMode = false;
  #tokenField = null;
  #tokenToggle = null;
  #searchControls = null;
  #panels = null;
  #currentPhrase = '';
  #reflectSeq = 0;
  #reflectTimer = null;
  #syncTimer = null;
  #resultsPanel = null;
  #root = null;
  #currentPageId = null;
  #favoritesList = null;
  // Client-side pseudo-tab: favorites are not a filter criterion (no token
  // keys), so they never come from the server tab list - the modal owns this
  // identifier and renders the nav item and panel for it itself.
  #favoritesTabId = '__favorites';
  #favoritesNavItem = null;
  #refreshDebounce = null;
  // Live match-count preview (opt-out via the livePreviewCount ext_conf
  // setting - see BackendAssetsListener). Guarded the same way #tokenMode
  // guards #scheduleTokenFieldSync(): the form stays the source of truth in
  // token view too, but re-querying on every keystroke there would count
  // against a form the token field has not finished reflecting into yet.
  #countEnabled = false;
  #countNotice = null;
  // The resolved-count text and the skeleton placeholder - exactly one of the
  // two is ever visible; see #showCountLoading()/#hideCountLoading().
  #countTextSpan = null;
  #countSkeletonSpan = null;
  #countDebounce = null;
  // Delayed-show timer for the skeleton - separate from #countDebounce
  // (which gates whether a request is sent at all): see #refreshCount().
  #countLoadingTimer = null;
  // Guards against out-of-order responses, same pattern as #reflectSeq below.
  #countSeq = 0;
  // Guards the async gap between the open request and the modal appearing: on a
  // slow instance a second click arrives while the configuration is still in
  // flight, and would build a second modal.
  #opened = false;

  async open(currentPhrase, currentPageId, onApply) {
    if (this.#opened) {
      return;
    }
    this.#opened = true;

    try {
      await this.#build(currentPhrase, currentPageId, onApply);
    } catch (error) {
      this.#opened = false;
      throw error;
    }
  }

  async #build(currentPhrase, currentPageId, onApply) {
    this.#onApply = onApply;
    this.#currentPageId = currentPageId;
    this.#currentPhrase = currentPhrase ?? '';
    // This class is exported as a singleton, so every field outlives the modal
    // it belonged to. The baseline is re-established on 'shown' below; until
    // then a null baseline keeps #isDirty() false, so closing the modal again
    // right away cannot be misread as a pending selection.
    this.#baselineState = null;
    this.#skipCloseGuard = false;
    // Points into the previous modal's (now detached) footer until re-created.
    this.#pendingNotice = null;
    this.#resetButton = null;
    this.#countNotice = null;
    this.#countTextSpan = null;
    this.#countSkeletonSpan = null;
    this.#countEnabled = '1' === (TYPO3.settings?.PagetreeFacets?.livePreviewCount ?? '');
    // #countSeq, #countDebounce and #countLoadingTimer need no reset here: the
    // counter is monotonic and both timers were already cleared by
    // #teardown() on the previous close.
    // Token view belongs to the modal instance, not to the singleton: the field
    // and the toggle are rebuilt hidden/unpressed by #render() below, so leaving
    // the flag on would describe a view that is not on screen - #computePhrase()
    // would hand Apply the fresh (empty) field's value and clear the tree filter.
    this.#tokenMode = false;
    this.#configuration = await this.#requestConfiguration(this.#currentPhrase);
    if (!this.#configuration.tabs.length) {
      this.#opened = false;
      return;
    }
    this.#activeTab = (this.#configuration.tabs.find((tab) => !this.#isTabEmpty(tab)) ?? this.#configuration.tabs[0]).identifier;

    this.#modal = Modal.advanced({
      title: TYPO3.lang?.['pagetreeFacets.modal.title'] ?? 'Filter page tree',
      size: Modal.sizes.large,
      content: this.#render(),
      // Core puts these on the <dialog>, which gives us a scope for the few rules
      // that have to reach its own markup (the title element holding the brand
      // icon). Without it those selectors would restyle every backend modal, since
      // this stylesheet is loaded backend-wide.
      additionalCssClasses: ['pagetree-facets-modal'],
      buttons: [
        {
          text: TYPO3.lang?.['pagetreeFacets.modal.cancel'] ?? 'Cancel',
          btnClass: 'btn-default',
          icon: 'actions-close',
          trigger: () => { this.#modal?.hideModal(); },
        },
        {
          text: TYPO3.lang?.['pagetreeFacets.modal.reset'] ?? 'Reset',
          btnClass: 'btn-default',
          icon: 'actions-refresh',
          // Rendered as the button's name attribute, which is how we find it
          // again to inject its class/title and to enable/disable it (see
          // #refreshActiveIndicators()) - same technique #applyButton uses. The
          // icon itself is declared above instead: Modal.advanced()'s own button
          // renderer already supports an `icon` field, so only the class and
          // title genuinely need post-render injection.
          name: 'pagetree-facets-reset',
          trigger: () => { this.#resetAll(); },
        },
        {
          text: TYPO3.lang?.['pagetreeFacets.modal.apply'] ?? 'Apply',
          btnClass: 'btn-primary',
          icon: 'actions-check',
          // Rendered as the button's name attribute, which is how we find it
          // again to enable/disable it (see #refreshApplyState).
          name: 'pagetree-facets-apply',
          trigger: () => { this.#serializeAndApply(); },
        },
      ],
    });
    this.#modal.addEventListener('typo3-modal-shown', () => {
      const root = this.#modal.querySelector('.pagetree-facets');
      root?.addEventListener('keydown', (event) => {
        // Buttons are excluded: Enter is their own activation key, and
        // preventDefault() here would swallow it - a keyboard user could never
        // reach the help toggle or "copy link".
        if (event.key === 'Enter' && !['TEXTAREA', 'BUTTON'].includes(event.target.tagName)) {
          event.preventDefault();
          this.#serializeAndApply();
        }
      });
      // Brand mark in front of the modal title. Core's title is a plain string
      // property, so there is no markup route through it - but the title element
      // holds that string as a Lit part bounded by marker comments, and prepending
      // lands outside that range, so a title update cannot displace the node.
      // Injected into the title element rather than the header on purpose: the
      // header is justify-content:space-between, so a third child there would push
      // the title into the middle instead of leaving it beside the icon.
      // Purely decorative - the title carries the meaning - hence aria-hidden.
      const brandIcon = decorativeIcon('pagetree-facets');
      brandIcon.className = 'pagetree-facets__brand';
      this.#modal.querySelector('.t3js-modal-title')?.prepend(brandIcon);

      // Same one-shot-injection technique as the brand icon above, but only for
      // the extra class and title: those are not part of Modal.advanced()'s
      // button config API, so they are added directly to the rendered <button>
      // once, right after the footer exists - mirroring how #applyButton is
      // looked up here too. The icon itself is declared in the buttons array
      // above and rendered by core's own button template.
      this.#resetButton = this.#modal.querySelector('button[name="pagetree-facets-reset"]');
      // The button config just above always names it, so this is only ever
      // false if core's own button template stopped honouring `name` -
      // untestable without breaking that assumption on purpose (see this
      // method's own docblock on why the optional chaining stays anyway).
      /* v8 ignore next 4 */
      if (this.#resetButton) {
        this.#resetButton.classList.add('pagetree-facets__reset');
        this.#resetButton.title = TYPO3.lang?.['pagetreeFacets.modal.reset.description']
          ?? 'Removes every criterion here. The page tree keeps its current filter until you apply.';
      }

      // The notice talks about the Apply button, so it belongs beside it, in the
      // modal's own footer rather than in our content. That footer is Lit-
      // rendered, but its children are a single array part for the buttons,
      // bounded by marker comments - prepending lands outside that range, so a
      // button re-render cannot displace the node. `t3js-` is core's own
      // convention for "JavaScript may target this". Should the markup ever
      // change, the optional chaining leaves the status detached and invisible;
      // the close guard, which is the actual safety net, does not depend on it.
      // The count joins it: it previews what Apply will do.
      const status = document.createElement('div');
      status.className = 'pagetree-facets__status';
      if (this.#countEnabled) {
        status.append(this.#renderCountNotice());
      }
      status.append(this.#renderPendingNotice());
      this.#modal.querySelector('.t3js-modal-footer')?.prepend(status);

      // Populate the active-filter chips from the hydrated state once the modal
      // is in the DOM (the chip list is derived from the live form controls).
      // Nothing has changed yet - this only mirrors the baseline - so the
      // count's own immediate refresh below must not flash a skeleton first.
      this.#refreshActiveIndicators(false);

      // Baseline for the Apply button: the state as hydrated from the phrase
      // already applied to the tree. Applying an unchanged filter is a no-op, so
      // the button stays disabled until something actually differs - which also
      // makes it obvious that picking a criterion is not applying it.
      this.#applyButton = this.#modal.querySelector('button[name="pagetree-facets-apply"]');
      this.#baselineState = JSON.stringify(this.#collectFormState());
      this.#refreshApplyState();
      if (this.#countEnabled && this.#hasSavableFilter()) {
        // #refreshActiveIndicators() above already armed a debounced refresh via
        // #scheduleCountRefresh() - cancel it so it cannot fire a second, redundant
        // request moments after this immediate one. A criterion-less baseline
        // needs neither: #hasSavableFilter() being false means #scheduleCountRefresh()
        // already took its own "nothing active" branch and hid the notice.
        clearTimeout(this.#countDebounce);
        this.#refreshCount(); // populate immediately - no debounce for the very first value
      }
    });
    // Core fires this cancelable (doHideModal() bails on defaultPrevented) and
    // routes every close through it - Close button, ESC, the X and a backdrop
    // click all end up in doHideModal() - so one listener covers them all.
    this.#modal.addEventListener('typo3-modal-hide', (event) => {
      if (this.#skipCloseGuard || !this.#isDirty()) {
        return;
      }
      event.preventDefault();
      this.#confirmPendingSelection();
    });
    // Only fired after an actual close, so an intercepted one keeps the modal's
    // state (timers, open dropdowns) intact - which is what the guard needs.
    this.#modal.addEventListener('typo3-modal-hidden', () => this.#teardown());
  }

  // Everything that outlives the modal's own DOM: pending debounced refreshes,
  // the token view's reflect/sync timers and the document-level scroll
  // listeners of open user dropdowns.
  #teardown() {
    this.#opened = false;
    clearTimeout(this.#refreshDebounce);
    clearTimeout(this.#countDebounce);
    clearTimeout(this.#countLoadingTimer);
    this.#cancelTokenTimers();
    closeOpenUserDropdowns();
  }

  #render() {
    const wrap = document.createElement('div');
    wrap.className = 'pagetree-facets';
    wrap.append(this.#renderHeader(), this.#renderBody());
    // One listener for the whole content: a body-level one would never see the
    // header controls (freetext, site scope, page scope), which change the
    // filter just as much. Text inputs fire per keystroke and get the full
    // (debounced) refresh; discrete controls refresh the apply state
    // immediately and are covered chip-wise by the body's change listener.
    wrap.addEventListener('change', () => {
      this.#refreshApplyState();
      this.#scheduleCountRefresh();
    });
    wrap.addEventListener('input', (event) => {
      if (event.target.matches('input[type="text"]')) {
        this.#scheduleRefresh();
      } else {
        this.#refreshApplyState();
      }
    });
    // Handed to the user picker as its reparent target, so its dropdown escapes
    // the scrolling panel's overflow (the module explains why it needs one).
    // Modal.advanced() renders `content` into its own Lit-managed custom element -
    // appending directly to that element is invisible (nodes it did not create are
    // outside its render tree), but this wrapper is plain DOM we fully own, so
    // appending here is safe.
    this.#root = wrap;
    return wrap;
  }

  // The continuous top region: freetext search, optional site scope and the
  // removable chips that mirror the currently active tab criteria.
  #renderHeader() {
    const header = document.createElement('div');
    header.className = 'pagetree-facets__header';

    const search = document.createElement('div');
    search.className = 'pagetree-facets__search';
    // Freetext (and the optional site scope) share the top slot with the token
    // editor; kept as a group so token view can hide both at once.
    const freetextRow = this.#renderFreetext();
    this.#searchControls = [freetextRow];
    this.#tokenField = this.#renderTokenField();
    this.#tokenToggle = this.#renderTokenToggle();
    // The toggle is glued to the field it switches - the same button-group shape
    // the page tree's own toolbar uses (see facets-toolbar.js). Both fields live
    // inside it because they take turns: whichever is visible, the button sits
    // against its trailing edge rather than against a hidden one.
    const searchGroup = document.createElement('div');
    searchGroup.className = 'pagetree-facets__search-group';
    searchGroup.append(freetextRow, this.#tokenField, this.#tokenToggle);
    search.append(searchGroup);
    if ((this.#configuration.sites ?? []).length > 1) {
      const siteRow = this.#renderSiteScope();
      search.append(siteRow);
      this.#searchControls.push(siteRow);
    }
    // Help stays on its own: it explains the dialog rather than switching how
    // the filter is edited, so grouping it with the toggle would suggest a
    // kinship the two do not have.
    const help = renderHelp({ hasPageScope: Boolean(this.#currentPageId) });
    search.append(renderHelpToggle(help));
    header.append(search, help);

    // Utility row: the page scope on the left, the filter-wide actions on the
    // right. They share a row so the active-filter area below spends its height
    // on chips only, instead of a full row on two links.
    this.#utility = document.createElement('div');
    this.#utility.className = 'pagetree-facets__utility';

    // No page open (e.g. a module without a page context) -> nothing to
    // scope to, so the control would be permanently unusable; skip it
    // entirely rather than show a checkbox that can never be checked.
    if (this.#currentPageId) {
      this.#utility.append(this.#renderPageScope());
    }

    const copyLink = document.createElement('button');
    copyLink.type = 'button';
    copyLink.className = 'pagetree-facets__copy-link btn btn-sm btn-link d-inline-flex align-items-center gap-1';
    copyLink.append(decorativeIcon('actions-clipboard'), document.createTextNode(TYPO3.lang?.['pagetreeFacets.modal.copyLink'] ?? 'Copy link'));
    // The title says what the action does, not what it is called - a label
    // reads "Copy link", but what ends up on the clipboard is a whole view.
    copyLink.title = TYPO3.lang?.['pagetreeFacets.modal.copyLink.description']
      ?? 'Copies a link to this view with the current filter attached.';
    copyLink.addEventListener('click', () => this.#copyLink());

    // "Save current filter" sits alongside "Copy link" - both export the phrase
    // currently configured.
    const { toggle: saveToggle, form: saveForm } = buildSaveFavoriteForm({
      onSave: (label) => this.#saveFavorite(label),
    });

    // Sharing or saving an empty filter is meaningless, so the actions only
    // appear once something is active (see #refreshActiveIndicators, whose
    // `savable` flag also disables the footer's Reset button).
    this.#actions = document.createElement('div');
    this.#actions.className = 'pagetree-facets__actions';
    this.#actions.hidden = true;
    this.#actions.append(copyLink, saveToggle);
    // The name form joins this row instead of opening one below it: as its own
    // row it pushed the chips and the whole body down by ~50px on every save.
    // While it is open the row's other occupants step aside (see the CSS), and
    // the row reserves its height, so neither state moves anything.
    this.#utility.append(this.#actions, saveForm);
    header.append(this.#utility);

    // Selection row: the removable chips mirroring the currently *selected*
    // criteria - selected, not necessarily applied, which is what the pending
    // notice in the footer spells out. It stays present at all times - with no
    // criteria it holds a note instead of chips, so the header keeps its height
    // and nothing below jumps as the first filter activates.
    this.#active = document.createElement('div');
    this.#active.className = 'pagetree-facets__active';

    this.#chips = document.createElement('div');
    this.#chips.className = 'pagetree-facets__chips';

    this.#hint = renderHint();

    this.#active.append(this.#hint, this.#chips);

    header.append(this.#active);
    return header;
  }

  #renderBody() {
    const body = document.createElement('div');
    body.className = 'pagetree-facets__body row';
    body.append(this.#renderNavigation(), this.#renderPanels());
    // Keep chips and per-tab counts in sync with the live controls. In token
    // view the form is the other editable half, so a form edit also mirrors
    // back into the phrase field (#scheduleTokenFieldSync is a no-op otherwise).
    // Text inputs get their (debounced) indicator refresh from the wrapper's
    // input listener - the same event bubbles there - so per keystroke this
    // one only owns the token-field sync.
    body.addEventListener('change', () => {
      this.#refreshActiveIndicators();
      this.#scheduleTokenFieldSync();
    });
    body.addEventListener('input', (event) => {
      if (event.target.matches('input[type="text"]')) {
        this.#scheduleTokenFieldSync();
      }
    });
    return body;
  }

  #renderNavigation() {
    const nav = document.createElement('div');
    nav.className = 'col-3 pagetree-facets__nav';
    nav.append(buildFilterSearchInput({
      onQuery: (query) => this.#applyFilterSearch(query),
    }));
    const list = document.createElement('ul');
    list.className = 'list-unstyled';

    // Favorites lead the navigation, above every filter group - quick access to
    // saved filters is the first thing an editor reaches for.
    list.append(this.#renderFavoritesNavItem());

    // Tabs arrive priority-ordered, so their groups interleave (content, state,
    // content, ...). Bucket them by group first, keeping first-seen order, so
    // each group heading is rendered exactly once.
    const groups = new Map();
    for (const tab of this.#configuration.tabs) {
      const key = tab.group ?? '';
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(tab);
    }

    for (const [group, tabs] of groups) {
      if (group !== '') {
        const heading = document.createElement('li');
        heading.className = 'pagetree-facets__nav-group text-muted text-uppercase';
        heading.textContent = group;
        list.append(heading);
      }
      for (const tab of tabs) {
        list.append(this.#renderNavItem(tab));
      }
    }

    // Roving tabindex (see #switchTab): only the active item is a tab stop, so a
    // single Tab out of the navigation reaches the panel instead of walking past
    // every remaining tab first. Arrows then move within the navigation.
    //
    // Deliberately NOT role="tablist": that role admits only tabs as children,
    // and this navigation interleaves group headings, so claiming it would
    // promise a structure we cannot honour. A list of buttons with a roving tab
    // stop is the honest description, and arrow support is what makes it usable.
    list.addEventListener('keydown', (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (undefined === step && !['Home', 'End'].includes(event.key)) {
        return;
      }
      // Empty tabs are disabled and the favorites item hides itself while there
      // is nothing saved - neither may swallow an arrow press.
      const items = [...this.#modal.querySelectorAll('.pagetree-facets__nav-item')]
        .filter((item) => !item.disabled && true !== item.closest('li')?.hidden);
      if (0 === items.length) {
        return;
      }
      event.preventDefault();
      const current = items.indexOf(event.target.closest('.pagetree-facets__nav-item'));
      const next = 'Home' === event.key
        ? 0
        : ('End' === event.key ? items.length - 1 : (current + step + items.length) % items.length);
      items[next].focus();
      // Automatic activation: the panels are already in the DOM, so switching as
      // the user arrows costs nothing and makes browsing them immediate.
      this.#switchTab(items[next].dataset.tab);
    });

    nav.append(list);
    return nav;
  }

  #renderNavItem(tab) {
    const empty = this.#isTabEmpty(tab);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pagetree-facets__nav-item'
      + (tab.identifier === this.#activeTab ? ' active' : '')
      + (empty ? ' is-empty' : '');
    button.dataset.tab = tab.identifier;
    button.disabled = empty;
    if (tab.identifier === this.#activeTab) {
      button.setAttribute('aria-current', 'true');
    }
    button.tabIndex = tab.identifier === this.#activeTab ? 0 : -1;
    // Label text kept in its own node so the active-criteria dot can be toggled
    // live (see #setNavDot) without clobbering the label.
    const text = document.createElement('span');
    text.textContent = tab.label;
    button.append(text);
    if (empty) {
      // A tooltip for the pointer; screen readers get the reason as part of the
      // name, since a disabled button never takes focus to show a tooltip.
      const reasonText = TYPO3.lang?.['pagetreeFacets.modal.tabEmpty'] ?? 'No options available';
      button.title = reasonText;
      const reason = document.createElement('span');
      reason.className = 'visually-hidden';
      reason.textContent = reasonText;
      // Keeps the two parts apart in the accessible name.
      const separator = document.createElement('span');
      separator.className = 'visually-hidden';
      separator.textContent = ', ';
      button.append(separator, reason);
    }
    if (!empty) {
      button.addEventListener('click', () => this.#switchTab(tab.identifier, true));
    }
    item.append(button);
    return item;
  }

  // A tab is "empty" when every field is a choice type (checkbox-group / select
  // / radio-presets) with zero options - e.g. Translations on a single-language
  // site. Freeform fields (text, user-picker) are always usable regardless of
  // options, so their presence means the tab is never considered empty.
  #isTabEmpty(tab) {
    const fields = tab.configuration.fields ?? [];
    if (!fields.length) {
      return true;
    }
    const choiceTypes = ['checkbox-group', 'select', 'radio-presets'];
    return fields.every((field) => choiceTypes.includes(field.type) && (field.options ?? []).length === 0);
  }

  #renderPanels() {
    this.#panels = document.createElement('div');
    this.#panels.className = 'col-9 pagetree-facets__panels';
    this.#populatePanels();
    return this.#panels;
  }

  // (Re)fill the panels container from the current configuration. Run on first
  // render and on every token-view reflect, where a freshly hydrated config has
  // replaced the tab states and the panels must be rebuilt to match.
  #populatePanels() {
    this.#panels.replaceChildren(this.#renderFavoritesPanel());
    for (const tab of this.#configuration.tabs) {
      this.#panels.append(this.#renderPanel(tab));
    }
    this.#resultsPanel = document.createElement('div');
    this.#resultsPanel.className = 'pagetree-facets__search-results';
    this.#resultsPanel.hidden = true;
    this.#panels.append(this.#resultsPanel);
  }

  #applyFilterSearch(query) {
    const trimmed = query.trim().toLowerCase();
    if ('' === trimmed) {
      this.#resultsPanel.hidden = true;
      this.#modal.querySelectorAll('.pagetree-facets__panel').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== this.#activeTab;
      });
      this.#modal.querySelectorAll('.pagetree-facets__nav-item').forEach((item) => {
        const isActive = item.dataset.tab === this.#activeTab;
        item.classList.toggle('active', isActive);
        if (isActive) {
          item.setAttribute('aria-current', 'true');
        }
      });
      return;
    }
    this.#modal.querySelectorAll('.pagetree-facets__panel').forEach((panel) => { panel.hidden = true; });
    // Search mode has no current tab, so aria-current has to go with the styling -
    // otherwise it would keep announcing a tab that is no longer shown. The roving
    // tab stop deliberately stays put: it remains the way back into the nav.
    this.#modal.querySelectorAll('.pagetree-facets__nav-item').forEach((item) => {
      item.classList.remove('active');
      item.removeAttribute('aria-current');
    });
    this.#resultsPanel.replaceChildren(renderSearchResults(
      findFilterMatches(this.#configuration.tabs, trimmed),
      {
        // The criterion a result stands for lives in a now-hidden panel; the proxy
        // row mirrors that control and writes back to it.
        findControl: (tab, field, option) => this.#modal.querySelector(
          `[name="${tab.identifier}[${field.name}]"][value="${CSS.escape(option.value)}"]`,
        ),
      },
    ));
    this.#resultsPanel.hidden = false;
  }

  // Single-line editor for the whole token phrase, hidden until token view is
  // on. Editing is debounced into #reflectTokenQuery so the form re-hydrates
  // without a round trip per keystroke.
  #renderTokenField() {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-control pagetree-facets__token-field';
    input.dataset.role = 'token-query';
    input.hidden = true;
    input.spellcheck = false;
    input.autocapitalize = 'off';
    input.autocomplete = 'off';
    input.setAttribute('autocorrect', 'off');
    const aria = TYPO3.lang?.['pagetreeFacets.modal.tokenView.ariaLabel'] ?? 'Filter tokens';
    input.setAttribute('aria-label', aria);
    input.placeholder = TYPO3.lang?.['pagetreeFacets.modal.tokenView.placeholder'] ?? '';
    input.addEventListener('input', () => {
      this.#cancelTokenTimers();
      this.#reflectTimer = window.setTimeout(() => this.#reflectTokenQuery(), 250);
    });
    return input;
  }

  #renderTokenToggle() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm btn-default pagetree-facets__token-toggle';
    // Labelled, not icon-only: a bare code icon did not say that the filter can
    // be edited as text.
    button.title = TYPO3.lang?.['pagetreeFacets.modal.tokenView.description'] ?? 'Shows the whole filter as editable text.';
    button.setAttribute('aria-pressed', 'false');
    button.append(decorativeIcon('actions-code'), document.createTextNode(TYPO3.lang?.['pagetreeFacets.modal.tokenView'] ?? 'Text'));
    button.addEventListener('click', () => this.#toggleTokenMode());
    return button;
  }

  #renderFreetext() {
    // Freetext must survive the modal round trip - it is a first-class
    // criterion (intersected engine-side), not decoration.
    const row = document.createElement('div');
    row.className = 'form-group pagetree-facets__freetext';
    const input = document.createElement('input');
    input.className = 'form-control';
    input.type = 'text';
    input.dataset.role = 'freetext';
    const freetextLabel = TYPO3.lang?.['pagetreeFacets.modal.freetext'] ?? 'Page title or UID';
    input.placeholder = freetextLabel;
    input.setAttribute('aria-label', freetextLabel);
    input.value = this.#configuration.freetext ?? '';
    row.append(clearable(input));
    return row;
  }

  #renderSiteScope() {
    const row = document.createElement('div');
    row.className = 'form-group pagetree-facets__site';
    const select = document.createElement('select');
    select.className = 'form-select';
    select.dataset.role = 'site-scope';
    select.setAttribute('aria-label', TYPO3.lang?.['pagetreeFacets.modal.allSites'] ?? 'All sites');
    select.append(new Option(TYPO3.lang?.['pagetreeFacets.modal.allSites'] ?? 'All sites', ''));
    for (const site of this.#configuration.sites) {
      const option = new Option(site.identifier, site.identifier, false, site.identifier === this.#configuration.activeSite);
      select.append(option);
    }
    row.append(select);
    return row;
  }

  // "under:<uid>" scope - a quick toggle, not a picker: there is only ever
  // one meaningful value ("the page I have open right now"), unlike the site
  // dropdown's several named options. Re-checking it always captures
  // #currentPageId fresh at Apply time (see #computePhrase) rather than
  // preserving whatever page a previously-hydrated token pointed at.
  #renderPageScope() {
    const wrap = document.createElement('div');
    wrap.className = 'form-check pagetree-facets__page-scope';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'form-check-input';
    checkbox.id = 'pagetree-facets__page-scope';
    checkbox.dataset.role = 'page-scope';
    checkbox.checked = null !== this.#configuration.pageScope;

    const label = document.createElement('label');
    label.className = 'form-check-label';
    label.setAttribute('for', checkbox.id);
    label.textContent = TYPO3.lang?.['pagetreeFacets.modal.pageScope'] ?? 'Search from current page down';
    label.title = TYPO3.lang?.['pagetreeFacets.modal.pageScope.description']
      ?? 'Only includes the page you currently have open and its subpages.';

    wrap.append(checkbox, label);
    return wrap;
  }

  #renderPanel(tab) {
    const panel = document.createElement('div');
    panel.className = 'pagetree-facets__panel';
    panel.dataset.panel = tab.identifier;
    panel.hidden = tab.identifier !== this.#activeTab;
    for (const field of tab.configuration.fields ?? []) {
      panel.append(renderField(tab, field, {
        // #root is read lazily: it is only assigned once #render() finished, which
        // is after every field has been built.
        getRoot: () => this.#root,
        // A label resolving late (e.g. a be_user picker's uid -> name lookup)
        // re-renders a chip's text, not a value - the count is unaffected, so
        // its own immediate refresh must not flash a skeleton over it.
        onLabelResolved: () => this.#refreshActiveIndicators(false),
      }));
    }
    return panel;
  }

  // Personal favorites: saved filter phrases, surfaced as a first-class tab at
  // the top of the navigation. The panel lists them (load on click, × to
  // remove); creating one lives in the header next to "Copy link". All three
  // round-trip through the AJAX endpoints, updating the in-memory list in place.
  #renderFavoritesNavItem() {
    const item = document.createElement('li');
    // No favorites yet -> the whole tab is hidden. It reveals itself the moment
    // the first one is saved and hides again when the last is removed
    // (see #updateFavoritesVisibility). The header's "Save current filter" is the
    // entry point in the meantime, so nothing becomes unreachable.
    item.hidden = 0 === (this.#configuration.favorites ?? []).length;
    this.#favoritesNavItem = item;

    const button = document.createElement('button');
    button.type = 'button';
    // Never the active tab at this point: #build() always picks a real tab's
    // identifier as the initial #activeTab, and #switchTab() (not a re-render)
    // is what moves the active/aria-current/tabIndex state afterwards - see
    // its own generic .pagetree-facets__nav-item pass, which covers this item
    // too.
    button.className = 'pagetree-facets__nav-item';
    button.dataset.tab = this.#favoritesTabId;
    button.tabIndex = -1;
    const text = document.createElement('span');
    text.textContent = TYPO3.lang?.['pagetreeFacets.modal.favorites'] ?? 'Favorites';
    button.append(text);
    button.addEventListener('click', () => this.#switchTab(this.#favoritesTabId, true));
    item.append(button);
    return item;
  }

  #renderFavoritesPanel() {
    const panel = document.createElement('div');
    panel.className = 'pagetree-facets__panel pagetree-facets__panel--favorites';
    panel.dataset.panel = this.#favoritesTabId;
    panel.hidden = this.#favoritesTabId !== this.#activeTab;
    this.#favoritesList = document.createElement('div');
    this.#favoritesList.className = 'pagetree-facets__favorites-list';
    // The same fieldset/legend shape every other panel gets from renderField(),
    // so this one starts on the same line and in the same rhythm instead of
    // opening straight into rows. The heading repeats the tab label exactly as
    // the single-field tabs do (Page type, Page state, SEO).
    const group = document.createElement('fieldset');
    group.className = 'form-group';
    const legend = document.createElement('legend');
    legend.className = 'form-label';
    legend.textContent = TYPO3.lang?.['pagetreeFacets.modal.favorites'] ?? 'Favorites';
    group.append(legend, this.#favoritesList);
    panel.append(group);
    this.#renderFavoriteChips();
    return panel;
  }

  #renderFavoriteChips() {
    this.#favoritesList.replaceChildren(...favoriteRows(this.#configuration.favorites ?? [], {
      onLoad: (tokenString) => this.#loadFavorite(tokenString),
      onRemove: (tokenString) => this.#removeFavorite(tokenString),
    }));
  }

  // Loading, not applying. A favorite is a selection like any other, and this
  // modal's whole contract is that selecting is not applying - the pending
  // notice, the Apply button's dirty state and the close guard all exist for
  // that. Applying straight from the list was the one path that drove past the
  // guard, discarding an unapplied selection without asking.
  //
  // Trade-off: the phrase goes through the form, so Apply re-serializes it and
  // drops what the form cannot represent (unknown keys, tokens of disabled
  // tabs). The stored favorite itself is untouched - only what was loaded from
  // it is canonical.
  async #loadFavorite(tokenString) {
    if (this.#tokenMode) {
      // The typed field is authoritative in token view, so it has to carry the
      // favorite too - otherwise Apply would hand over the phrase it replaced.
      this.#cancelTokenTimers();
      this.#tokenField.value = tokenString;
    }
    this.#adoptConfiguration(await this.#requestConfiguration(tokenString));
  }

  // Show the favorites tab only while there is at least one favorite. When the
  // last one is removed while the tab is open, fall back to the first usable
  // filter tab so the panel does not linger empty.
  #updateFavoritesVisibility() {
    const hasFavorites = (this.#configuration.favorites ?? []).length > 0;
    // #renderFavoritesNavItem() always runs once per modal, before this method
    // is ever reachable (it is only called from #removeFavorite/#saveFavorite,
    // both requiring an already-open modal) - so this is never actually null.
    /* v8 ignore next 3 */
    if (this.#favoritesNavItem) {
      this.#favoritesNavItem.hidden = !hasFavorites;
    }
    if (!hasFavorites && this.#favoritesTabId === this.#activeTab) {
      const fallback = this.#configuration.tabs.find((tab) => !this.#isTabEmpty(tab)) ?? this.#configuration.tabs[0];
      // Only undefined if this.#configuration.tabs is itself empty - which
      // #build() already refuses to open a modal for. Reachable only via a
      // token-view reflect/loadFavorite response that legitimately empties
      // tabs while favorites is the open tab, an edge case not worth staging
      // for its own sake.
      /* v8 ignore next 3 */
      if (fallback) {
        this.#switchTab(fallback.identifier);
      }
    }
  }

  async #saveFavorite(label) {
    const tokenString = await this.#computePhrase();
    if ('' === tokenString.trim()) {
      return; // nothing configured to save - the action is hidden in this case anyway
    }
    this.#adoptFavorites(await addFavorite(label, tokenString));
    Notification.success(
      TYPO3.lang?.['pagetreeFacets.modal.favoriteSaved.title'] ?? 'Favorite saved',
      TYPO3.lang?.['pagetreeFacets.modal.favoriteSaved.message'] ?? 'The current filter was saved to your favorites.',
    );
  }

  async #removeFavorite(tokenString) {
    this.#adoptFavorites(await removeFavorite(tokenString));
  }

  // Both endpoints answer with the complete new list, so the in-memory copy is
  // replaced rather than patched - and the list plus the tab's own visibility have
  // to follow in lockstep, which is why neither caller does this by hand.
  #adoptFavorites(favorites) {
    this.#configuration.favorites = favorites;
    this.#renderFavoriteChips();
    this.#updateFavoritesVisibility();
  }

  // Is there anything worth saving as a favorite? Mirrors what #collectFormState
  // feeds the serialize endpoint, so freetext and the two scopes count too, not
  // just tab criteria.
  #hasSavableFilter() {
    const state = this.#collectFormState();

    return Object.keys(state.states).length > 0
      || '' !== state.site
      || state.pageScope > 0
      || '' !== state.freetext.trim();
  }

  /**
   * @param {boolean} activated - true when the user picked this tab outright
   *   (click, Enter, Space) rather than arrowing onto it. Only then does focus
   *   move on into the panel: while arrow-browsing it has to stay in the
   *   navigation, or the next arrow press would have nothing to move from.
   */
  #switchTab(identifier, activated = false) {
    this.#activeTab = identifier;
    // Picking a tab directly always exits search mode - otherwise the results
    // list and the newly-shown panel would be visible at the same time.
    const filterSearch = this.#modal.querySelector('[data-role="filter-search"]');
    // #renderNavigation() always renders it, unconditionally - unlike the site
    // scope or page scope controls, there is no configuration that omits it.
    /* v8 ignore next 3 */
    if (filterSearch) {
      filterSearch.value = '';
    }
    this.#resultsPanel.hidden = true;
    this.#modal.querySelectorAll('.pagetree-facets__nav-item').forEach((el) => {
      const isActive = el.dataset.tab === identifier;
      el.classList.toggle('active', isActive);
      // The active item is the navigation's single tab stop, which is what makes
      // one Tab press land in the panel (see the keydown handler in
      // #renderNavigation). aria-current carries the same state for assistive
      // technology, since without role="tab" there is no aria-selected to set.
      el.tabIndex = isActive ? 0 : -1;
      if (isActive) {
        el.setAttribute('aria-current', 'true');
      } else {
        el.removeAttribute('aria-current');
      }
    });
    this.#modal.querySelectorAll('.pagetree-facets__panel').forEach((el) => {
      el.hidden = el.dataset.panel !== identifier;
    });

    if (!activated) {
      return;
    }
    // Runs after the panel was unhidden above - offsetParent is only meaningful
    // once it is actually rendered, and controls behind a proxy (the visually
    // hidden switch inputs) must not swallow the focus.
    //
    // jsdom implements no layout at all, so offsetParent is always null there
    // regardless of visibility (see vitest.config.js's own docblock on this) -
    // `target` can therefore never be found under this suite, only in a real
    // browser (see Tests/Playwright). `panel` itself is only null for an
    // `identifier` with no matching panel, which #switchTab() is never called
    // with in practice.
    /* v8 ignore start */
    const panel = this.#modal.querySelector(`.pagetree-facets__panel[data-panel="${identifier}"]`);
    const target = [...panel?.querySelectorAll('input:not([type="hidden"]), select, textarea, button, [tabindex]:not([tabindex="-1"])') ?? []]
      .find((el) => !el.disabled && null !== el.offsetParent);
    if (target) {
      target.focus();

      return;
    }
    /* v8 ignore stop */
    // `panel` is only null for an identifier with no matching panel at all -
    // #switchTab() is never actually called with one (nav items and the
    // favorites item both carry a real, existing identifier).
    /* v8 ignore next 5 */
    if (panel) {
      // An options-less panel (e.g. favorites before anything is saved) still has
      // to receive focus, or activating it would leave focus behind in the nav.
      panel.tabIndex = -1;
      panel.focus();
    }
  }

  // Coalesce per-keystroke refreshes: the full pass below walks every control
  // in the modal (chips, nav counts, apply state) twice over, which is wasted
  // work between keystrokes. 100ms is imperceptible for the indicators.
  #scheduleRefresh() {
    clearTimeout(this.#refreshDebounce);
    this.#refreshDebounce = setTimeout(() => this.#refreshActiveIndicators(), 100);
  }

  // Debounced separately from #scheduleRefresh() (chip refresh, 100ms): a
  // network round trip needs a longer window than a local DOM re-render, so
  // rapid clicks/keystrokes settle before a request goes out at all.
  #scheduleCountRefresh(showLoadingImmediately = true) {
    if (!this.#countEnabled || this.#tokenMode) {
      return;
    }
    if (!this.#hasSavableFilter()) {
      // Nothing active - the endpoint would resolve this to null anyway (see
      // FilterResolutionService), so skip the round trip rather than showing
      // a skeleton just to hide it again once that null comes back. Also
      // supersedes whatever request is still in flight from a criterion that
      // was just cleared, so its (now irrelevant) response cannot land later
      // and reopen the notice.
      clearTimeout(this.#countDebounce);
      clearTimeout(this.#countLoadingTimer);
      ++this.#countSeq;
      // #countNotice is built in the shown listener, before the first
      // #refreshActiveIndicators() call that can reach this - so it always
      // already exists.
      /* v8 ignore next 3 */
      if (this.#countNotice) {
        this.#countNotice.hidden = true;
      }
      return;
    }
    // The previous count is stale the instant a criterion changes - showing it
    // while the debounce/request are still pending would misrepresent it as
    // current. The skeleton reflects that immediately, rather than waiting on
    // the debounced #refreshCount() and its own (much shorter) in-flight delay
    // - which still runs too, but by then the skeleton is already showing.
    // showLoadingImmediately is false for #refreshActiveIndicators() callers
    // where nothing actually changed - see its own doc comment.
    if (showLoadingImmediately) {
      this.#showCountLoading(this.#countSeq);
    }
    clearTimeout(this.#countDebounce);
    this.#countDebounce = window.setTimeout(() => this.#refreshCount(), 350);
  }

  async #refreshCount() {
    const seq = ++this.#countSeq;
    // Delayed-show, not immediate: a request that resolves within 10ms never
    // shows anything but its own result - only a request slow enough to cross
    // this mark becomes visible as the skeleton in the meantime. Clearing
    // whatever the previous call's own timer left pending is safe
    // unconditionally right here: seq was just incremented, so this call is by
    // definition the newest one, and the synchronous prefix of #refreshCount()
    // (up to its first await) always runs to completion before any other call
    // can touch #countLoadingTimer - so whatever this clears can only belong
    // to a strictly older call. The two clears further down do NOT get that
    // guarantee for free (time has passed, an await has happened), which is
    // why each of those is guarded by a seq check first.
    clearTimeout(this.#countLoadingTimer);
    this.#countLoadingTimer = window.setTimeout(() => this.#showCountLoading(seq), 10);
    let count;
    let truncated;
    try {
      const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_count)
        .post(this.#collectFormState());
      ({ count, truncated } = await response.resolve());
    } catch {
      // network/parse failure - keep the last known count on screen, no error
      // surfaced. Only touch the shared timer/notice if no newer call has
      // superseded this one in the meantime - otherwise this failure would
      // wrongly cancel a newer, still-legitimate call's own pending "show
      // skeleton" timer. If the skeleton had already replaced the text (a
      // slow request that then failed), revert back to it rather than
      // leaving it shown forever.
      if (seq === this.#countSeq) {
        clearTimeout(this.#countLoadingTimer);
        this.#hideCountLoading();
      }
      return;
    }
    if (seq !== this.#countSeq || !this.#countNotice || this.#tokenMode) {
      return; // superseded by a newer request, the modal has moved on, or token view took over in the meantime
    }
    clearTimeout(this.#countLoadingTimer);
    this.#hideCountLoading(); // no-op if the skeleton was never shown (the common, fast-response case)
    if (null === count) {
      this.#countNotice.hidden = true;
      return;
    }
    this.#countNotice.hidden = false;
    // No page matches every criterion: worth noticing before Apply empties the tree.
    this.#countNotice.classList.toggle('is-zero', 0 === count);
    this.#countTextSpan.textContent = this.#matchCountLabel(count, truncated);
  }

  // Two call sites: #scheduleCountRefresh() calls it immediately, synchronously
  // with the change itself, so the seq check there is a no-op by construction
  // (nothing can have superseded a call that just happened). #refreshCount()'s
  // own delayed-show timer calls it again once its in-flight delay elapses -
  // that one DOES need the check, since it fires from an independent timer
  // that a newer request, a closed modal or a switch to token mode may have
  // overtaken by the time it goes off.
  #showCountLoading(seq) {
    // The guard this method exists for (see its docblock): a newer request, a
    // closed modal or a switch to token mode overtaking this specific delayed
    // timer inside its own 10ms window. Reproducing that deterministically
    // needs either fake timers (which this suite deliberately avoids - real
    // requests and real debounces are the point) or racing real ones against
    // a 10ms margin, which would make the suite flaky rather than prove
    // anything more than the comment above already states.
    /* v8 ignore next 3 */
    if (seq !== this.#countSeq || !this.#countNotice || this.#tokenMode) {
      return;
    }
    this.#countNotice.hidden = false;
    this.#countTextSpan.hidden = true;
    this.#countSkeletonSpan.hidden = false;
  }

  // Reverts to the text span - whatever it last held, never cleared by the
  // skeleton toggle itself. A no-op when the skeleton was never shown.
  #hideCountLoading() {
    if (!this.#countNotice) {
      return;
    }
    this.#countSkeletonSpan.hidden = true;
    this.#countTextSpan.hidden = false;
  }

  #matchCountLabel(count, truncated = false) {
    if (truncated) {
      return (TYPO3.lang?.['pagetreeFacets.modal.matchCount.truncated'] ?? '%d+ matching pages').replace('%d', count);
    }
    if (0 === count) {
      return TYPO3.lang?.['pagetreeFacets.modal.matchCount.zero'] ?? 'No matching pages';
    }
    if (1 === count) {
      return TYPO3.lang?.['pagetreeFacets.modal.matchCount.one'] ?? '1 matching page';
    }
    return (TYPO3.lang?.['pagetreeFacets.modal.matchCount.other'] ?? '%d matching pages').replace('%d', count);
  }

  // Rebuild the active-filter chips and nav dots from the current control state.
  // Called on open and after every change so the header always mirrors reality.
  //
  // @param {boolean} showLoadingImmediately - forwarded to #scheduleCountRefresh().
  //   False for callers where nothing the count depends on actually changed
  //   (the initial open, a field's label resolving late) - showing the
  //   skeleton there would flash it on screen for no reason before the
  //   caller's own real refresh (or nothing at all) replaces it.
  #refreshActiveIndicators(showLoadingImmediately = true) {
    // #chips is built synchronously in #render(), before #build() returns and
    // before any control/change listener that could call this exists.
    /* v8 ignore next 3 */
    if (!this.#chips) {
      return;
    }
    const criteria = this.#collectActiveCriteria();
    this.#chips.replaceChildren(...criteria.map((criterion) => this.#renderChip(criterion)));
    // The active row is always present; it shows either the chips or a note -
    // swapping the two keeps the height constant. In token view the phrase
    // already lists every criterion, so the row shows the syntax reference.
    const showChips = criteria.length > 0 && !this.#tokenMode;
    this.#chips.hidden = !showChips;
    this.#hint.hidden = showChips;
    // The actions (Copy link / Save current filter) and the Reset button
    // (now in the footer, see #build()) both act on the whole phrase, so they
    // follow whether anything is savable - freetext or a scope alone counts,
    // not just tab-criteria chips. In token view the phrase can hold tokens
    // the form cannot mirror, so the typed field decides instead. Computed
    // once here so the actions row's hidden state and Reset's disabled state
    // can never disagree.
    const savable = this.#tokenMode
      ? '' !== this.#tokenField.value.trim()
      : this.#hasSavableFilter();
    this.#actions.hidden = !savable;
    if (this.#resetButton) {
      this.#resetButton.disabled = !savable;
    }
    // The utility row always stays present, reserving its min-height. At the
    // root node there is no page-scope checkbox, so collapsing it here left the
    // header shorter than on a normal page - the whole modal sat higher and
    // then jumped down as soon as a filter activated and the actions appeared.
    // Keeping the empty row costs one row gap but keeps the layout stable.
    this.#utility.hidden = false;
    // Covers the programmatic paths (reset, chip removal, search-result proxies)
    // that change controls without firing events on the wrapper.
    this.#refreshApplyState();
    this.#scheduleCountRefresh(showLoadingImmediately);

    const counts = new Map();
    for (const criterion of criteria) {
      counts.set(criterion.tab, (counts.get(criterion.tab) ?? 0) + 1);
    }
    this.#modal.querySelectorAll('.pagetree-facets__nav-item').forEach((item) => {
      // The favorites tab is not a filter criterion, so it never carries a count.
      if (item.dataset.tab === this.#favoritesTabId) {
        return;
      }
      this.#setNavCount(item, counts.get(item.dataset.tab) ?? 0);
    });
  }

  // Clear every criterion in place (all tab controls plus freetext and site)
  // and refresh the header. Stays in the modal - Apply still has to confirm.
  #resetAll() {
    this.#modal.querySelectorAll('.pagetree-facets__body [name]').forEach((input) => {
      if (input.tagName === 'SELECT') {
        Array.from(input.options).forEach((option) => { option.selected = false; });
      } else if (input.type === 'checkbox' || input.type === 'radio') {
        clearChoice(input);
      } else {
        input.value = '';
        delete input.dataset.value;
        delete input.dataset.label;
      }
    });
    const freetext = this.#modal.querySelector('[data-role="freetext"]');
    // Unlike site/page scope below, #renderFreetext() renders this
    // unconditionally - there is no configuration that omits it.
    /* v8 ignore next 3 */
    if (freetext) {
      freetext.value = '';
    }
    const site = this.#modal.querySelector('[data-role="site-scope"]');
    if (site) {
      site.value = '';
    }
    const pageScope = this.#modal.querySelector('[data-role="page-scope"]');
    if (pageScope) {
      pageScope.checked = false;
    }
    // Reset clears everything, so the token field (the other editable view) has
    // to go empty too - otherwise it would re-seed the just-cleared form.
    if (this.#tokenMode) {
      this.#cancelTokenTimers();
      this.#tokenField.value = '';
    }
    this.#refreshActiveIndicators();
  }

  #setNavCount(item, count) {
    let badge = item.querySelector('.pagetree-facets__nav-count');
    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'pagetree-facets__nav-count';
        item.append(badge);
      }
      badge.textContent = String(count);
    } else {
      badge?.remove();
    }
  }

  // One entry per selected value across all tabs. Each carries a human label and
  // a `remove` closure bound to the concrete control, so deselecting a chip just
  // unsets that control and lets the change listener refresh everything.
  #collectActiveCriteria() {
    const criteria = [];
    const freetext = this.#modal.querySelector('[data-role="freetext"]');
    if (freetext && '' !== freetext.value.trim()) {
      const prefix = TYPO3.lang?.['pagetreeFacets.modal.freetext'] ?? 'Page title or UID';
      criteria.push(this.#criterion(prefix, null, freetext.value.trim(), () => {
        freetext.value = '';
        // clearable() hides the field's own × on this event.
        freetext.dispatchEvent(new Event('input', { bubbles: true }));
      }));
    }
    for (const tab of this.#configuration.tabs) {
      const fields = distinctFields(tab);
      const nameCounts = fieldNameCounts(tab);
      // A name that occurs more than once in the raw (non-deduplicated) field
      // list is bucketed (e.g. RecordsTab's `table` split into TYPO3 Core/News/
      // Other, ContentElementTab's `ce` split per wizard group) - each field's
      // `label` there is a section heading, not a criterion name, so those
      // always fall back to the tab label. Only among the remaining,
      // non-bucketed names does it make sense to prefix with the field label,
      // and only when there is more than one of them (e.g. Activity: "Last
      // updated" vs "Created") - otherwise the tab label reads cleaner and a
      // single field would just repeat itself.
      const nonBucketedCount = fields.filter((field) => 1 === nameCounts.get(field.name)).length;
      for (const field of fields) {
        // fields (= distinctFields(tab)) and nameCounts are both built from
        // the same tab.configuration.fields, so field.name is always a key
        // here - `?? 0` guards a lookup miss that cannot actually happen.
        /* v8 ignore next */
        const bucketed = (nameCounts.get(field.name) ?? 0) > 1;
        const prefix = bucketed ? tab.label : (nonBucketedCount > 1 ? field.label : tab.label);
        const inputs = this.#modal.querySelectorAll(`[name="${tab.identifier}[${field.name}]"]`);
        for (const input of inputs) {
          if (input.tagName === 'SELECT') {
            for (const option of input.selectedOptions) {
              criteria.push(this.#criterion(prefix, tab, option.textContent.trim() || option.value, () => { option.selected = false; }));
            }
          } else if (input.type === 'checkbox' || input.type === 'radio') {
            // Not the neutral option ("Any time"): it is the absence of a criterion.
            if (input.checked && '' !== input.value) {
              // Scoped to the dedicated label span, not the whole <label>'s
              // textContent - that would also pick up the visually-hidden
              // option-description span (see optionHelp in Filter/form-controls.js).
              const label = input.closest('label')?.querySelector('.pagetree-facets__option-label')?.textContent.trim() || input.value;
              criteria.push(this.#criterion(prefix, tab, label, () => { clearChoice(input); }));
            }
          } else if (this.#effectiveValue(input).trim() !== '') {
            const label = input.dataset.label || input.value.trim();
            criteria.push(this.#criterion(prefix, tab, label, () => {
              input.value = '';
              delete input.dataset.value;
              delete input.dataset.label;
            }));
          }
        }
      }
    }
    return criteria;
  }

  // Lives in the modal footer, left of the buttons (see the call site for why
  // that injection is safe). role=status announces it politely - it reacts to the
  // user's own action and must not interrupt - and it carries icon and text, so
  // the state is never conveyed by colour alone.
  #renderPendingNotice() {
    this.#pendingNotice = document.createElement('p');
    this.#pendingNotice.className = 'pagetree-facets__pending';
    this.#pendingNotice.setAttribute('role', 'status');
    this.#pendingNotice.hidden = true;
    this.#pendingNotice.append(
      decorativeIcon('actions-info-circle'),
      document.createTextNode(TYPO3.lang?.['pagetreeFacets.modal.pending']
        ?? 'Not applied yet — choose "Apply" to filter the page tree.'),
    );

    return this.#pendingNotice;
  }

  // Lives in the footer status, before the pending notice. A polite live region,
  // announced once the debounced count settles. The skeleton only hides the
  // text span, never clears it, so a failed or superseded request falls back to
  // the last known count.
  #renderCountNotice() {
    this.#countNotice = document.createElement('p');
    this.#countNotice.className = 'pagetree-facets__match-count';
    this.#countNotice.hidden = true;
    // The notice is the live region, not the span inside it: the span is hidden
    // while counting, and a region that is shown and hidden is announced unreliably.
    this.#countNotice.setAttribute('role', 'status');
    this.#countNotice.setAttribute('aria-live', 'polite');
    this.#countTextSpan = document.createElement('span');
    this.#countTextSpan.className = 'pagetree-facets__match-count-text';
    this.#countSkeletonSpan = document.createElement('span');
    this.#countSkeletonSpan.className = 'pagetree-facets__match-count-skeleton';
    this.#countSkeletonSpan.hidden = true;
    this.#countSkeletonSpan.setAttribute('aria-hidden', 'true');
    this.#countNotice.append(this.#countTextSpan, this.#countSkeletonSpan);
    return this.#countNotice;
  }

  // Does the current selection differ from the phrase the tree is actually
  // filtered by? Three things depend on the answer - the Apply button, the
  // pending notice and the close guard - so this stays the only place that
  // decides, and they can never disagree.
  #isDirty() {
    if (null === this.#baselineState) {
      return false;
    }
    if (this.#tokenMode) {
      // The form-state baseline no longer describes what is authoritative, so
      // diff the typed phrase against the one already applied to the tree.
      return this.#tokenField.value.trim() !== this.#currentPhrase.trim();
    }
    return JSON.stringify(this.#collectFormState()) !== this.#baselineState;
  }

  #refreshApplyState() {
    if (!this.#applyButton || null === this.#baselineState) {
      return;
    }
    const dirty = this.#isDirty();
    // Applying an unchanged filter is a no-op, so the button stays disabled
    // until something actually differs - which also makes it obvious that
    // picking a criterion is not applying it.
    this.#applyButton.disabled = !dirty;
    // Driven by the dirty state, not by whether anything is selected: removing
    // the last chip empties the selection while the tree is still filtered, and
    // that case needs the notice most of all.
    //
    // #pendingNotice is always set together with #applyButton and
    // #baselineState, in that order, in the same 'typo3-modal-shown' handler -
    // the guard above already guarantees it exists by the time this line runs.
    /* v8 ignore next 3 */
    if (this.#pendingNotice) {
      this.#pendingNotice.hidden = !dirty;
    }
  }

  // Closing with a selection that was never applied. Three options rather than a
  // two-button warning: re-picking a filter is cheap, so a plain "are you sure"
  // on every ESC would be friction - offering the likely intent as well turns the
  // interception into a shortcut. Buttons with a `trigger` do not auto-dismiss in
  // core, so each branch closes the confirmation itself.
  #confirmPendingSelection() {
    const confirmation = Modal.confirm(
      TYPO3.lang?.['pagetreeFacets.modal.pendingConfirm.title'] ?? 'Selection not applied',
      TYPO3.lang?.['pagetreeFacets.modal.pendingConfirm.message']
        ?? 'You picked filter criteria but never applied them, so the page tree is unchanged.',
      SeverityEnum.warning,
      [
        {
          // ESC and the backdrop close only the confirmation, which lands on this
          // same branch - the safe one - and leaves the filter modal open.
          text: TYPO3.lang?.['pagetreeFacets.modal.pendingConfirm.back'] ?? 'Keep editing',
          btnClass: 'btn-default',
          trigger: () => { confirmation.hideModal(); },
        },
        {
          text: TYPO3.lang?.['pagetreeFacets.modal.pendingConfirm.discard'] ?? 'Discard selection',
          // Neutral: discarding loses nothing that cannot be picked again.
          btnClass: 'btn-default',
          trigger: () => {
            confirmation.hideModal();
            // Without this the guard would intercept the second attempt as well.
            this.#skipCloseGuard = true;
            this.#modal?.hideModal();
          },
        },
        {
          text: TYPO3.lang?.['pagetreeFacets.modal.pendingConfirm.apply'] ?? 'Apply and close',
          btnClass: 'btn-primary',
          // #serializeAndApply() closes the modal and bypasses the guard itself.
          trigger: () => {
            confirmation.hideModal();
            this.#serializeAndApply();
          },
        },
      ],
    );
  }

  // For dataset.picker controls (currently: user-picker), the visible .value is
  // a display label / in-progress query, not the wire value - dataset.value is
  // the source of truth (absent/empty = no selection yet).
  #effectiveValue(input) {
    return undefined !== input.dataset.picker ? (input.dataset.value ?? '') : input.value;
  }

  // `label` stays the joined form: it is the chip's accessible name, which has to
  // read as one phrase no matter how the two halves are styled apart visually.
  #criterion(prefix, tab, valueLabel, remove) {
    return { tab: tab?.identifier ?? null, prefix, value: valueLabel, label: `${prefix}: ${valueLabel}`, remove };
  }

  #renderChip(criterion) {
    const chip = document.createElement('span');
    chip.className = 'pagetree-facets__chip';
    // Two spans inside the label wrapper rather than two chip children: the chip's
    // own gap is what separates the label from the remove button, and reusing it
    // between prefix and value would space them out like separate items. A real
    // space keeps the phrase intact for selection and copy.
    const text = document.createElement('span');
    text.className = 'pagetree-facets__chip-label';
    const prefix = document.createElement('span');
    prefix.className = 'pagetree-facets__chip-prefix';
    prefix.textContent = `${criterion.prefix}:`;
    const value = document.createElement('span');
    value.className = 'pagetree-facets__chip-value';
    value.textContent = criterion.value;
    text.append(prefix, document.createTextNode(' '), value);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'pagetree-facets__chip-remove';
    const removeLabel = `${criterion.label} – ${TYPO3.lang?.['pagetreeFacets.modal.removeFilter'] ?? 'remove filter'}`;
    remove.setAttribute('aria-label', removeLabel);
    // Several × in a row: the tooltip has to name which criterion this one drops.
    remove.title = removeLabel;
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      criterion.remove();
      this.#refreshActiveIndicators();
    });
    chip.append(text, remove);
    return chip;
  }

  // Enter token view: reveal the editable phrase field seeded from the current
  // form (serialized *before* the flag flips). The form stays fully editable
  // and becomes the other half of a two-way sync - not a read-only mirror.
  async #toggleTokenMode() {
    if (this.#tokenMode) {
      this.#exitTokenMode();
      return;
    }
    const phrase = await this.#computePhrase();
    this.#tokenMode = true;
    this.#tokenToggle.setAttribute('aria-pressed', 'true');
    this.#tokenField.value = phrase;
    for (const control of this.#searchControls) {
      control.hidden = true;
    }
    this.#tokenField.hidden = false;
    this.#swapHint(true);
    this.#tokenField.focus();
    // A count refresh armed just before entering token mode (e.g. during the
    // #computePhrase() await above) must not land afterwards - #refreshCount()'s
    // own guard also checks #tokenMode, this is belt-and-suspenders. Same for a
    // pending "show the skeleton" timer: it must not fire once token mode has
    // taken over, even though #showCountLoading()'s own guard would no-op it.
    clearTimeout(this.#countDebounce);
    clearTimeout(this.#countLoadingTimer);
    // #scheduleCountRefresh() shows the skeleton the instant a criterion
    // changes (see there), so a request already in flight when token mode
    // takes over can leave it mid-loading - #refreshCount()'s own #tokenMode
    // guard then skips its usual #hideCountLoading() call on return. Resetting
    // it here keeps the notice's internal text/skeleton split consistent
    // (not just its own outer hidden flag) for whenever it becomes visible
    // again, even though neither is visible while the notice itself is hidden.
    this.#hideCountLoading();
    if (this.#countNotice) {
      this.#countNotice.hidden = true; // token mode has its own authoritative source - see #scheduleCountRefresh's guard
    }
    this.#refreshActiveIndicators();
    this.#refreshApplyState();
  }

  #swapHint(textMode) {
    const hint = renderHint(textMode);
    this.#hint.replaceWith(hint);
    this.#hint = hint;
  }

  #exitTokenMode() {
    this.#cancelTokenTimers();
    this.#tokenMode = false;
    this.#tokenToggle.setAttribute('aria-pressed', 'false');
    this.#tokenField.hidden = true;
    this.#swapHint(false);
    for (const control of this.#searchControls) {
      control.hidden = false;
    }
    // The form already mirrors the last reflected phrase, so there is nothing
    // to sync back - just restore the indicators/Apply state for form editing.
    this.#refreshActiveIndicators();
    this.#refreshApplyState();
  }

  // Token field -> form: re-hydrate the whole form from the typed phrase so
  // chips, counts and controls show what it resolves to. The field itself is
  // never rebuilt, so the caret stays put; a sequence guard drops out-of-order
  // responses from fast typing. Rebuilding fires no input events, so this never
  // triggers the reverse (form -> field) sync.
  async #reflectTokenQuery() {
    const seq = ++this.#reflectSeq;
    const configuration = await this.#hydrateConfiguration(this.#tokenField.value);
    // A newer keystroke won, or token view was left while the request was in
    // flight - either way this response is stale.
    if (seq !== this.#reflectSeq || !this.#tokenMode) {
      return;
    }
    this.#adoptConfiguration(configuration);
  }

  async #requestConfiguration(phrase) {
    const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_configuration)
      .withQueryArguments({ phrase })
      .get();

    return response.resolve();
  }

  // The vocabulary loaded on open does not change while the modal is open, so a
  // typed phrase only needs the state it decides. The one exception is the site
  // scope: the language options depend on it, a changed scope reloads everything.
  async #hydrateConfiguration(phrase) {
    const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_configuration)
      .withQueryArguments({ phrase, hydrate: 1 })
      .get();
    const hydration = await response.resolve();
    if ((hydration.activeSite ?? null) !== (this.#configuration.activeSite ?? null)) {
      return this.#requestConfiguration(phrase);
    }
    const states = new Map(hydration.tabs.map((tab) => [tab.identifier, tab.state]));

    return {
      ...this.#configuration,
      tabs: this.#configuration.tabs.map((tab) => ({ ...tab, state: states.get(tab.identifier) ?? {} })),
      pageScope: hydration.pageScope,
      freetext: hydration.freetext,
    };
  }

  // Replace the hydrated state wholesale and bring every derived surface with
  // it. The order is the point: the panels hold the controls that the chips,
  // counts and Apply state are read from, so they have to exist first.
  #adoptConfiguration(configuration) {
    this.#configuration = configuration;
    this.#populatePanels();
    this.#syncHeaderControlsFromConfig();
    this.#refreshActiveIndicators();
    this.#refreshApplyState();
  }

  // Form -> token field: mirror a structured edit back into the phrase. Only
  // active in token view; debounced like the reverse direction. Writing the
  // field value programmatically fires no input event, so it does not loop back
  // into #reflectTokenQuery. Trade-off: re-serializing from the form canonicalises
  // the phrase and drops tokens the form cannot represent (unknown / disabled).
  #scheduleTokenFieldSync() {
    if (!this.#tokenMode) {
      return;
    }
    this.#cancelTokenTimers();
    this.#syncTimer = window.setTimeout(() => this.#syncTokenFieldFromForm(), 250);
  }

  async #syncTokenFieldFromForm() {
    const phrase = await this.#serializeForm();
    if (!this.#tokenMode) {
      return; // token view was left while the request was in flight
    }
    this.#tokenField.value = phrase;
    this.#refreshApplyState();
  }

  // Drop any pending propagation in either direction. Called whenever a surface
  // is touched (so the last-touched one wins) or token view is left/reset.
  #cancelTokenTimers() {
    window.clearTimeout(this.#reflectTimer);
    window.clearTimeout(this.#syncTimer);
  }

  // Freetext, site scope and page scope live outside the panels, so
  // #populatePanels leaves them untouched; keep them in step with a freshly
  // hydrated config so exiting token view reveals a correct form.
  #syncHeaderControlsFromConfig() {
    const freetext = this.#modal.querySelector('[data-role="freetext"]');
    // Unconditionally rendered - see the same guard in #resetAll(). Only the
    // `if` itself is dead; `?? ''` below is real (a reflected configuration
    // may genuinely omit freetext) and stays covered.
    /* v8 ignore next */
    if (freetext) {
      freetext.value = this.#configuration.freetext ?? '';
    }
    const site = this.#modal.querySelector('[data-role="site-scope"]');
    if (site) {
      site.value = this.#configuration.activeSite ?? '';
    }
    const pageScope = this.#modal.querySelector('[data-role="page-scope"]');
    if (pageScope) {
      pageScope.checked = null !== this.#configuration.pageScope;
    }
  }

  // The only path to the tree: everything else in the modal selects, this one
  // applies.
  async #serializeAndApply() {
    const phrase = await this.#computePhrase();
    // hideModal() runs before #onApply(), and neither #baselineState nor
    // #currentPhrase is refreshed afterwards - so the state still counts as
    // dirty here and the close guard would pop its dialog on the apply path
    // itself.
    this.#skipCloseGuard = true;
    this.#modal?.hideModal();
    this.#onApply?.(phrase);
  }

  // Same serialization Apply uses, factored out so "copy link" can share it -
  // both need the canonical phrase for whatever is currently configured in
  // the modal, not just what has already been applied to the tree.
  async #computePhrase() {
    if (this.#tokenMode) {
      // The field is authoritative in token view; return it verbatim so unknown
      // or otherwise unrepresentable tokens survive Apply / Copy link / Save
      // (unless a form edit has already re-serialized it - see #syncTokenField).
      return this.#tokenField.value.trim();
    }
    return this.#serializeForm();
  }

  async #serializeForm() {
    const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_serialize)
      .post(this.#collectFormState());
    const { phrase } = await response.resolve();
    return phrase;
  }

  // Everything the serialize endpoint needs, read straight off the live
  // controls. Kept separate from #computePhrase() because the Apply button's
  // enabled state compares this on every keystroke - that has to stay a local
  // DOM read, with no round trip.
  #collectFormState() {
    const states = {};
    for (const tab of this.#configuration.tabs) {
      const state = {};
      for (const field of distinctFields(tab)) {
        const inputs = this.#modal.querySelectorAll(`[name="${tab.identifier}[${field.name}]"]`);
        const values = [];
        for (const input of inputs) {
          if (input.tagName === 'SELECT') {
            values.push(...Array.from(input.selectedOptions).map((o) => o.value));
          } else if (input.type === 'checkbox' || input.type === 'radio') {
            if (input.checked && '' !== input.value) {
              values.push(input.value);
            }
          } else if (this.#effectiveValue(input) !== '') {
            values.push(this.#effectiveValue(input));
          }
        }
        if (values.length) {
          state[field.name] = values;
        }
      }
      if (Object.keys(state).length) {
        states[tab.identifier] = state;
      }
    }
    const site = this.#modal.querySelector('[data-role="site-scope"]')?.value ?? '';
    // Unlike site above (absent without multiple sites), freetext is always
    // rendered - `?.value` never actually needs the `?? ''` fallback.
    /* v8 ignore next */
    const freetext = this.#modal.querySelector('[data-role="freetext"]')?.value ?? '';
    // Always the page open right now, not whatever page a previously-hydrated
    // "under:" token pointed at - re-checking the box always means "here",
    // same mental model as ticking it fresh.
    const pageScopeCheckbox = this.#modal.querySelector('[data-role="page-scope"]');
    const pageScope = pageScopeCheckbox?.checked ? this.#currentPageId : 0;

    return { states, site, pageScope, freetext };
  }

  // Copies the current URL (module, page id, ...) with the filter phrase
  // attached as a query param, so opening the link reproduces this exact
  // view - not just the filter in isolation. facets-toolbar.js reads the same
  // param back out on load and applies it to the tree.
  async #copyLink() {
    const phrase = await this.#computePhrase();
    const url = new URL(window.location.href);
    url.searchParams.set('pagetreeFacetsFilter', phrase);
    try {
      await navigator.clipboard.writeText(url.toString());
      Notification.success(
        TYPO3.lang?.['pagetreeFacets.modal.linkCopied.title'] ?? 'Link copied',
        TYPO3.lang?.['pagetreeFacets.modal.linkCopied.message'] ?? 'The filter link was copied to your clipboard.',
      );
    } catch {
      Notification.error(
        TYPO3.lang?.['pagetreeFacets.modal.linkCopyFailed.title'] ?? 'Copy failed',
        TYPO3.lang?.['pagetreeFacets.modal.linkCopyFailed.message'] ?? 'Could not copy the link to your clipboard.',
      );
    }
  }

}

export default new FacetsModal();
