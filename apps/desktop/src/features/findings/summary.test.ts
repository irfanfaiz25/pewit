import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import type { Finding } from '@/lib/ipc/findings';
import { aFinding, aProject } from '@/test/findings';
import { countsOf } from './groups';
import { MAX_TITLES, summaryText } from './summary';

const many = (count: number, patch: Partial<Finding>): Finding[] =>
  Array.from({ length: count }, (_, at) =>
    aFinding({ id: `${JSON.stringify(patch)}${at}`, ...patch }),
  );

const twelve = [
  ...many(8, { state: 'done' }),
  ...many(2, { state: 'fixed' }),
  aFinding({ id: 'x', state: 'fixed', urgent: true, title: 'Cannot\npay', projectId: 'p1' }),
  aFinding({ id: 'y', round: 2, urgent: true, title: 'Total is wrong' }),
];
const draft = aFinding({ id: 'd', state: 'draft', urgent: true, title: 'Not yet' });

describe('the summary of a project', () => {
  beforeEach(() => i18n.changeLanguage('en'));
  afterAll(() => i18n.changeLanguage('en'));

  it('says how it stands and what is urgent, in both languages', async () => {
    expect(summaryText([...twelve, draft], 'New checkout', i18n.t)).toBe(
      [
        'New checkout: 8 of 12 done, 3 ready to check, 1 returned, 2 urgent',
        '',
        'Urgent:',
        '- Cannot pay',
        '- Total is wrong',
      ].join('\n'),
    );
    await i18n.changeLanguage('id');
    expect(summaryText([...twelve, draft], 'Checkout baru', i18n.t)).toBe(
      [
        'Checkout baru: 8 dari 12 beres, 3 siap dicek, 1 dikembalikan, 2 mendesak',
        '',
        'Mendesak:',
        '- Cannot pay',
        '- Total is wrong',
      ].join('\n'),
    );
  });

  it('says one line for none and for one, and never counts a draft', async () => {
    expect(summaryText([], 'Search', i18n.t)).toBe('Search: no findings yet');
    expect(summaryText([draft], 'Search', i18n.t)).toBe('Search: no findings yet');
    expect(summaryText([aFinding()], 'Search', i18n.t)).toBe('Search: 0 of 1 done');
    // Done says nothing about urgent or returned any more.
    const done = aFinding({ state: 'done', urgent: true, round: 3 });
    expect(summaryText([done], 'Search', i18n.t)).toBe('Search: 1 of 1 done');
    await i18n.changeLanguage('id');
    expect(summaryText([], 'Cari', i18n.t)).toBe('Cari: belum ada temuan');
    expect(summaryText([aFinding()], 'Cari', i18n.t)).toBe('Cari: 0 dari 1 beres');
  });

  it('names the project in a Space, and stops after some titles', () => {
    const urgent = many(MAX_TITLES + 3, { urgent: true, projectId: 'p1' });
    const lines = summaryText(urgent, 'Work', i18n.t, [aProject('p1', 'Checkout')]).split('\n');
    expect(lines[0]).toBe('Work: 0 of 13 done, 13 urgent');
    expect(lines[3]).toBe('- The total is wrong (Checkout)');
    expect(lines).toHaveLength(3 + MAX_TITLES + 1);
    expect(lines.at(-1)).toBe('- and 3 more');
  });

  it('has the numbers of the list', () => {
    const counts = countsOf(twelve);
    const text = summaryText(twelve, 'x', i18n.t);
    expect(text).toContain(`${counts.done} of ${counts.open + counts.fixed + counts.done} done`);
    expect(text).toContain(`${counts.fixed} ready to check`);
  });
});
