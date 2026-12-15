import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { KeyboardMap } from './KeyboardMap';
import { KEYBOARD_MAP } from './keyList';

describe('KeyboardMap', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('lists every group with its shortcuts', () => {
    render(<KeyboardMap />);
    for (const { group, rows } of KEYBOARD_MAP) {
      const list = screen.getByRole('list', { name: i18n.t(`settings.keys.groups.${group}`) });
      expect(within(list).getAllByRole('listitem')).toHaveLength(rows.length);
    }
    expect(screen.getByText('⌘1 … ⌘9')).toBeInTheDocument();
    expect(screen.getByText('Switch to the Space in that place')).toBeInTheDocument();
  });

  it('has a text for every row in English and in Indonesian', async () => {
    for (const language of ['en', 'id']) {
      await i18n.changeLanguage(language);
      for (const { group, rows } of KEYBOARD_MAP) {
        for (const row of rows) {
          expect(
            i18n.exists(`settings.keys.${group}.${row.id}`),
            `${language} ${group}.${row.id}`,
          ).toBe(true);
        }
      }
    }
  });

  it('is readable by assistive technology', () => {
    render(<KeyboardMap />);
    expectAccessible();
  });
});
