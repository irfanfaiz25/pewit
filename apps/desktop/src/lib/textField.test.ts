import { describe, expect, it } from 'vitest';
import { isTextField } from './textField';

const made = (html: string) => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box.querySelector('[data-t]');
};

describe('isTextField', () => {
  it.each([
    '<input data-t>',
    '<input type="date" data-t>',
    '<textarea data-t></textarea>',
    '<div contenteditable="true"><p data-t>a</p></div>',
  ])('is one: %s', (html) => {
    expect(isTextField(made(html))).toBe(true);
  });

  it.each(['<button data-t>a</button>', '<input type="checkbox" data-t>', '<p data-t>a</p>'])(
    'is not one: %s',
    (html) => {
      expect(isTextField(made(html))).toBe(false);
    },
  );

  it('is not one without a target', () => {
    expect(isTextField(null)).toBe(false);
  });
});
