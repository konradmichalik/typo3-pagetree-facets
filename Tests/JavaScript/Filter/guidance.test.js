import { beforeEach, describe, expect, it } from 'vitest';
import { renderHelp, renderHelpToggle, renderHint } from '@konradmichalik/pagetree-facets/Filter/guidance.js';

beforeEach(() => {
  globalThis.TYPO3 = { lang: {} };
});

describe('renderHint', () => {
  it('always produces a tip, even with no language files loaded', () => {
    const hint = renderHint();

    expect(hint.querySelector('span').textContent.length).toBeGreaterThan(0);
  });

  it('tells what to do next instead of a random tip', () => {
    // The form note is the same on every open, so it can never point at a
    // control this modal does not show.
    expect(renderHint().textContent).toBe(renderHint().textContent);
    expect(renderHint().textContent).toContain('Pick criteria on the left');
  });

  it('shows the syntax reference in the text view, formatted', () => {
    const hint = renderHint(true);

    expect(hint.textContent).not.toContain('`');
    expect(hint.querySelector('code').textContent).toBe('key:value');
  });

  it('hides its icon from assistive technology', () => {
    expect(renderHint().querySelector('typo3-backend-icon').getAttribute('aria-hidden')).toBe('true');
  });

  it('prefers a translated string over the fallback', () => {
    globalThis.TYPO3.lang = {
      'pagetreeFacets.modal.hint.form': 'Translated note',
      'pagetreeFacets.modal.hint.text': 'Translated reference',
    };

    expect(renderHint().textContent).toBe('Translated note');
    expect(renderHint(true).textContent).toBe('Translated reference');
  });
});

describe('renderHelp', () => {
  it('starts collapsed and carries an id to be referenced by', () => {
    const panel = renderHelp({ hasPageScope: false });

    expect(panel.hidden).toBe(true);
    expect(panel.id).toBeTruthy();
  });

  it('explains the page scope only while that control exists', () => {
    const withScope = renderHelp({ hasPageScope: true });
    const without = renderHelp({ hasPageScope: false });

    expect(withScope.querySelectorAll('li')).toHaveLength(5);
    expect(without.querySelectorAll('li')).toHaveLength(4);
    expect(withScope.textContent).toContain('Search from current page down');
    expect(without.textContent).not.toContain('Search from current page down');
  });

  it('says that a selection only takes effect on Apply', () => {
    // The chips look like applied filters; this is where that is spelled out.
    expect(renderHelp({ hasPageScope: false }).textContent).toContain('"Apply"');
  });

  it('covers the two things the panel used to be silent about', () => {
    // Favorites and the token view both postdate the original help text; a
    // reference panel that omits half the dialog is worse than a long one.
    const panel = renderHelp({ hasPageScope: false });

    expect(panel.textContent).toContain('Save a filter you use often');
    expect(panel.textContent).toContain('Text button');
  });

  it('spells out that loading a favorite is still only a selection', () => {
    // The one behaviour a user cannot guess from the list: a click loads, it
    // does not apply.
    expect(renderHelp({ hasPageScope: false }).textContent).toContain('loads it back in here');
  });
});

describe('the help panel\'s own close button', () => {
  const open = () => {
    const panel = renderHelp({ hasPageScope: false });
    const toggle = renderHelpToggle(panel);
    toggle.click();

    return { panel, toggle, close: panel.querySelector('.pagetree-facets__help-close') };
  };

  it('closes the panel and reports it on the toggle', () => {
    const { panel, toggle, close } = open();
    expect(panel.hidden).toBe(false);

    close.click();

    // Both come from one place, so the button cannot keep looking pressed.
    expect(panel.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('hands focus back rather than leaving it on a hidden node', () => {
    const { toggle, close } = open();
    document.body.append(toggle);

    close.click();

    expect(document.activeElement).toBe(toggle);
  });

  it('is named, being icon-only, and explains itself on hover', () => {
    const { close } = open();

    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(close.title).toBe('Closes this panel.');
  });
});

describe('renderHelpToggle', () => {
  it('points at the panel it controls', () => {
    const panel = renderHelp({ hasPageScope: false });
    const toggle = renderHelpToggle(panel);

    expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('is named, being icon-only', () => {
    const toggle = renderHelpToggle(renderHelp({ hasPageScope: false }));

    expect(toggle.getAttribute('aria-label')).toBe('Filter syntax');
    expect(toggle.textContent.trim()).toBe('');
  });

  it('expands and collapses, keeping aria-expanded truthful', () => {
    const panel = renderHelp({ hasPageScope: false });
    const toggle = renderHelpToggle(panel);

    toggle.click();
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    toggle.click();
    expect(panel.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
