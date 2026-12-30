import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readAnswer, writeAnswer } from '../../viewer/answers';
import { parseFindings } from '../../viewer/findings';
import * as beta20 from './beta20';

// A link lives for up to 30 days and Pewit is updated when the person wants, so 1.0.0-beta.20 and what is made now meet in both
// directions (D-174, D-185). `beta20.ts` is the code of that release.

const read = <T>(name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../vectors/${name}`), 'utf8')) as T;
const [before, after] = ['v4.json', 'v4-more.json'].map(
  (name) => read<{ plaintext: string }>(name).plaintext,
) as [string, string];

describe('1.0.0-beta.20 and now', () => {
  it('read a list of beta.20 the same', () => {
    const old = beta20.parseFindings(before);
    expect(old).not.toBeNull();
    expect(parseFindings(before)).toMatchObject(old as object);
  });

  it('read a list of now the same, but for what beta.20 does not know', () => {
    const old = beta20.parseFindings(after);
    expect(old?.items).toHaveLength(2);
    expect(old?.items[0]?.picture).toMatchObject({ width: 1600 });
    expect(parseFindings(after)).toMatchObject(old as object);
  });

  it('read an answer without a text the same', () => {
    const answer = { round: 2, state: 'fixed', by: 'Budi 🛠' } as const;
    expect(beta20.readAnswer(writeAnswer(answer))).toEqual(answer);
    expect(readAnswer(beta20.writeAnswer(answer))).toEqual(answer);
  });

  it('beta.20 skips an answer with a text, and takes the next one', () => {
    const { answer, said } = read<Record<'answer' | 'said', { plaintext: string }>>('parts.json');
    expect(beta20.readAnswer(said.plaintext)).toBeNull();
    expect(beta20.readAnswer(answer.plaintext)).toMatchObject({ state: 'fixed' });
  });
});
