import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { goToAnchor, RenderedMarkdown } from './RenderedMarkdown';

const doc =
  '[go](#second-part) [missing](#nowhere) [web](https://example.com)\n\n# First\n\n## Second part\n\ntext\n';

describe('RenderedMarkdown', () => {
  it('scrolls to the heading a link names and puts the focus there', async () => {
    const { container } = render(<RenderedMarkdown text={doc} />);
    const target = container.querySelector<HTMLElement>('#user-content-second-part');
    if (!target) throw new Error('no heading');
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    await userEvent.click(container.querySelector('a[href="#second-part"]') as Element);
    expect(scroll).toHaveBeenCalledOnce();
    expect(target).toHaveFocus();
  });

  it('does not follow the link to the page itself', async () => {
    const { container } = render(<RenderedMarkdown text={doc} />);
    const link = container.querySelector('a[href="#second-part"]') as Element;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('does nothing for a link to a heading that is not there, and leaves web links alone', async () => {
    const { container } = render(<RenderedMarkdown text={doc} />);
    const scroll = vi.fn();
    for (const heading of container.querySelectorAll('h1,h2'))
      (heading as HTMLElement).scrollIntoView = scroll;
    await userEvent.click(container.querySelector('a[href="#nowhere"]') as Element);
    expect(scroll).not.toHaveBeenCalled();
    const web = container.querySelector('a[href^="https"]') as Element;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    web.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('is calm when the user asked for less motion', () => {
    const root = document.createElement('div');
    root.innerHTML = '<h2 id="user-content-a">a</h2>';
    const scroll = vi.fn();
    (root.firstElementChild as HTMLElement).scrollIntoView = scroll;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(goToAnchor(root, '#a')).toBe(true);
    expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
    vi.unstubAllGlobals();
  });

  it('finds a heading whatever the case or %-escape of the link', () => {
    const root = document.createElement('div');
    root.innerHTML = '<h2 id="user-content-évaluation">é</h2>';
    expect(goToAnchor(root, '#%C3%89valuation')).toBe(true);
    expect(goToAnchor(root, '#Évaluation')).toBe(true);
    expect(goToAnchor(root, '#bad%')).toBe(false);
  });
});
