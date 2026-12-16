import { describe, expect, it } from 'vitest';
import { checklistOf } from './checklist';

describe('checklistOf', () => {
  it('keeps only the checklist lines, with their indents', () => {
    const body = 'Trip plan\n- [ ] passport\n  - [x] photo\nsome prose\n* [ ] tickets\n[ ] snacks';
    expect(checklistOf(body)).toBe('- [ ] passport\n  - [x] photo\n* [ ] tickets\n[ ] snacks');
  });

  it('is null for a note without a checklist', () => {
    expect(checklistOf('- milk\n- eggs')).toBeNull();
    expect(checklistOf('[link] here')).toBeNull();
    expect(checklistOf('')).toBeNull();
  });
});
