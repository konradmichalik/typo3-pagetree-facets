/**
 * This file is part of the "typo3_pagetree_facets" TYPO3 CMS extension.
 *
 * (c) 2026 Konrad Michalik <hej@konradmichalik.dev>
 */
import AjaxRequest from '@typo3/core/ajax/ajax-request.js';
import { decorativeIcon } from '@konradmichalik/pagetree-facets/Filter/form-controls.js';

/**
 * Personal favorites: saved filter phrases.
 *
 * This module holds the parts that do not depend on the modal's tab model - the
 * list rendering, the inline save form, and the two round trips. Which tab is
 * active, the navigation entry and the "hide the tab once the last favorite is
 * gone" fallback stay with the modal, because they are decisions about its tab
 * model rather than about favorites.
 *
 * Both endpoints answer with the complete new list rather than a delta, so the
 * caller replaces its copy instead of patching it.
 */

/**
 * One row per favorite: a wide button loading it into the modal, and a ×
 * removing it. Loading rather than applying is the modal's decision and is
 * explained at its call site - this module only reports the click.
 *
 * @param {Array<{label: string, tokenString: string}>} favorites
 * @param {{onLoad: (tokenString: string) => void, onRemove: (tokenString: string) => void}} handlers
 * @returns {HTMLElement[]} ready for replaceChildren()
 */
export function favoriteRows(favorites, { onLoad, onRemove }) {
  const removeLabel = TYPO3.lang?.['pagetreeFacets.modal.removeFavorite'] ?? 'Remove favorite';

  return favorites.map((favorite) => {
    const row = document.createElement('div');
    row.className = 'pagetree-facets__favorite';

    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'pagetree-facets__favorite-load';
    // Both halves earn their place: what the click does, and the raw phrase -
    // which the row itself no longer shows, having traded it for the resolved
    // criteria below.
    load.title = `${TYPO3.lang?.['pagetreeFacets.modal.loadFavorite.description']
      ?? 'Loads this filter into the dialog. It takes effect once you apply.'}\n${favorite.tokenString}`;
    const label = document.createElement('span');
    label.className = 'pagetree-facets__favorite-label';
    label.textContent = favorite.label;
    load.append(label);
    // What the filter actually looks for, in the words the rest of the modal
    // uses - the raw phrase stays on the button's title for anyone who wants it.
    // Resolved server-side (PhraseSummaryService); absent when the name already
    // is that summary, in which case the row would only repeat itself.
    if ((favorite.criteria ?? []).length) {
      const criteria = document.createElement('span');
      criteria.className = 'pagetree-facets__favorite-criteria';
      criteria.textContent = favorite.criteria.join(' · ');
      load.append(criteria);
    }
    load.addEventListener('click', () => onLoad(favorite.tokenString));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'pagetree-facets__favorite-remove';
    remove.textContent = '×';
    remove.title = removeLabel;
    remove.setAttribute('aria-label', `${favorite.label} – ${removeLabel}`);
    remove.addEventListener('click', () => onRemove(favorite.tokenString));

    row.append(load, remove);

    return row;
  });
}

/**
 * "Save current filter" as a toggle that reveals an inline name form, so the
 * actions row it sits in stays a single tidy line of links.
 *
 * @param {{onSave: (label: string) => void}} handlers
 * @returns {{toggle: HTMLElement, form: HTMLElement}} the caller places both -
 *   the toggle belongs in the actions row, the form below it.
 */
export function buildSaveFavoriteForm({ onSave }) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'pagetree-facets__favorite-add btn btn-sm btn-link d-inline-flex align-items-center gap-1';
  toggle.append(decorativeIcon('actions-star'), document.createTextNode(TYPO3.lang?.['pagetreeFacets.modal.saveFavorite'] ?? 'Save current filter'));
  toggle.title = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.description']
    ?? 'Saves the current filter under a name so you can reuse it later.';

  const form = document.createElement('div');
  form.className = 'pagetree-facets__favorite-form';
  form.hidden = true;

  const nameLabel = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.placeholder'] ?? 'Name this filter';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'form-control form-control-sm';
  input.placeholder = nameLabel;
  input.setAttribute('aria-label', nameLabel);

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn btn-sm btn-primary';
  save.textContent = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.save'] ?? 'Save';
  save.title = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.save.description']
    ?? 'Saves the filter under the name entered here.';

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-sm btn-default';
  cancel.textContent = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.cancel'] ?? 'Cancel';
  cancel.title = TYPO3.lang?.['pagetreeFacets.modal.saveFavorite.cancel.description']
    ?? 'Discards the name and closes this field.';

  const closeForm = () => {
    form.hidden = true;
    toggle.hidden = false;
    input.value = '';
  };
  const commit = () => {
    onSave(input.value);
    closeForm();
  };

  toggle.addEventListener('click', () => {
    toggle.hidden = true;
    form.hidden = false;
    input.focus();
  });
  cancel.addEventListener('click', closeForm);
  save.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => {
    if ('Enter' === event.key) {
      // Stop the modal-wide "Enter applies and closes" handler from firing too.
      event.preventDefault();
      event.stopPropagation();
      commit();
    } else if ('Escape' === event.key) {
      event.preventDefault();
      closeForm();
    }
  });

  form.append(input, save, cancel);

  return { toggle, form };
}

/**
 * @returns {Promise<Array<{label: string, tokenString: string}>>} the new list
 */
export async function addFavorite(label, tokenString) {
  const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_favorite_add)
    .post({ label: label.trim(), tokenString });

  return (await response.resolve()).favorites;
}

/**
 * @returns {Promise<Array<{label: string, tokenString: string}>>} the new list
 */
export async function removeFavorite(tokenString) {
  const response = await new AjaxRequest(TYPO3.settings.ajaxUrls.typo3_pagetree_facets_favorite_remove)
    .post({ tokenString });

  return (await response.resolve()).favorites;
}
