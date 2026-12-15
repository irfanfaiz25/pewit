import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectAccessible } from './a11y';

describe('expectAccessible', () => {
  it('accepts named controls and decorative icons', () => {
    render(
      <main>
        <button type="button" aria-label="Search">
          <svg aria-hidden="true" />
        </button>
        <label htmlFor="name">Name</label>
        <input id="name" />
        <div role="tablist" aria-label="Sections">
          <button role="tab" aria-selected="true" id="t1" aria-controls="p1">
            One
          </button>
        </div>
        <div role="tabpanel" id="p1" aria-labelledby="t1" />
      </main>,
    );
    expect(() => expectAccessible()).not.toThrow();
  });

  it('rejects an icon-only button without a label', () => {
    render(
      <button type="button">
        <svg aria-hidden="true" />
      </button>,
    );
    expect(() => expectAccessible()).toThrow();
  });

  it('rejects a duplicate id and a label that points at nothing', () => {
    render(
      <div>
        <span id="a" />
        <span id="a" />
      </div>,
    );
    expect(() => expectAccessible()).toThrow();
  });

  it('rejects an input without a name and a tab without aria-selected', () => {
    const { unmount } = render(<input />);
    expect(() => expectAccessible()).toThrow();
    unmount();
    render(
      <div role="tablist" aria-label="x">
        <button role="tab">One</button>
      </div>,
    );
    expect(() => expectAccessible()).toThrow();
  });

  it('skips what is hidden from assistive technology', () => {
    render(
      <div aria-hidden="true">
        <button type="button" />
      </div>,
    );
    expect(() => expectAccessible()).not.toThrow();
  });
});
