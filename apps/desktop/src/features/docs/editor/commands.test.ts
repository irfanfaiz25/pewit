import { describe, expect, it } from 'vitest';
import en from '@/lib/i18n/locales/en.json';
import id from '@/lib/i18n/locales/id.json';
import { ALL_COMMANDS, COMMANDS, formattingKeymap } from './commands';

describe('the command list', () => {
  it('gives every command a label in English and Indonesian', () => {
    for (const command of ALL_COMMANDS) {
      expect(en.editor.command).toHaveProperty(command.id);
      expect(id.editor.command).toHaveProperty(command.id);
    }
  });

  it('binds each key once, and shows the same keys it binds', () => {
    const keys = ALL_COMMANDS.flatMap((command) => (command.key ? [command.key] : []));
    expect(new Set(keys).size).toBe(keys.length);
    expect(formattingKeymap.map((binding) => binding.key)).toEqual(
      // That of a secret comes with the text of a note.
      keys.filter((key) => key !== 'Mod-Shift-h'),
    );
    for (const command of ALL_COMMANDS) {
      expect(Boolean(command.key)).toBe(Boolean(command.keys));
      expect(Boolean(command.key)).toBe(Boolean(command.aria));
    }
  });

  it('keeps the original shortcuts', () => {
    expect(COMMANDS.bold.key).toBe('Mod-b');
    expect(COMMANDS.italic.key).toBe('Mod-i');
    expect(COMMANDS.link.key).toBe('Mod-k');
    expect(COMMANDS.bullet.key).toBe('Mod-Shift-8');
    expect(COMMANDS.ordered.key).toBe('Mod-Shift-7');
    expect(COMMANDS.task.key).toBe('Mod-Shift-9');
  });
});
