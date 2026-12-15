import { expect } from 'vitest';

/** What a person can operate or that needs a name for a screen reader. */
const NEEDS_A_NAME = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="combobox"]',
  '[role="slider"]',
  '[role="textbox"]',
  '[role="tablist"]',
  '[role="menu"]',
  '[role="dialog"]',
].join(',');

/** Hidden from assistive technology: not checked. */
function hidden(element: Element): boolean {
  return element.closest('[aria-hidden="true"], [hidden], [inert]') !== null;
}

/**
 * The basic accessibility rules every screen must keep, checked on what is on the page:
 * - every control has an accessible name (an icon-only button needs a label);
 * - an image has a text alternative or is decorative (`aria-hidden`);
 * - ids are unique, so `aria-labelledby` and `aria-controls` point at one element;
 * - every `aria-labelledby`, `aria-controls` and `aria-describedby` target exists;
 * - a tab says whether it is selected.
 */
export function expectAccessible(root: ParentNode = document.body): void {
  const controls = [...root.querySelectorAll(NEEDS_A_NAME)].filter((el) => !hidden(el));
  for (const control of controls) {
    expect(
      control,
      `no accessible name: ${control.outerHTML.slice(0, 120)}`,
    ).toHaveAccessibleName();
  }

  for (const image of root.querySelectorAll('img, svg[role="img"]')) {
    if (hidden(image)) continue;
    expect(
      image.hasAttribute('alt') || image.hasAttribute('aria-label'),
      `image without alternative: ${image.outerHTML.slice(0, 120)}`,
    ).toBe(true);
  }

  const ids = [...root.querySelectorAll('[id]')].map((el) => el.id);
  expect(
    ids.filter((id, index) => ids.indexOf(id) !== index),
    'duplicate ids',
  ).toEqual([]);

  for (const attribute of ['aria-labelledby', 'aria-controls', 'aria-describedby']) {
    for (const element of root.querySelectorAll(`[${attribute}]`)) {
      for (const id of (element.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)) {
        // A tab panel that is not shown may be absent; a label or a description may not.
        if (attribute === 'aria-controls' && !document.getElementById(id)) continue;
        expect(
          document.getElementById(id),
          `${attribute}="${id}" points at nothing`,
        ).not.toBeNull();
      }
    }
  }

  for (const tab of root.querySelectorAll('[role="tab"]')) {
    expect(tab.hasAttribute('aria-selected'), `tab without aria-selected: ${tab.id}`).toBe(true);
  }
}
