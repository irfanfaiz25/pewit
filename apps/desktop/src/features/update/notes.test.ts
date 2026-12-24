import { describe, expect, it } from 'vitest';
import { parseReleaseNotes } from './notes';

const NOTES = `
### Changed

- Messages from the notch look **livelier**: each kind has its own colour.

### Added

- Timer on the island: a \`Timer\` tab with a countdown.
- AI access can now change what is already there, if you turn it on for that agent: see the settings.

This build is not signed with an Apple Developer ID.

SHA-256 is in the \`.sha256\` file next to the DMG.
`;

describe('parseReleaseNotes', () => {
  it('reads the groups and bullets, as plain text, and leaves the install words out', () => {
    expect(parseReleaseNotes(NOTES)).toEqual([
      {
        kind: 'changed',
        title: 'Messages from the notch look livelier',
        text: 'each kind has its own colour.',
      },
      { kind: 'added', title: 'Timer on the island', text: 'a Timer tab with a countdown.' },
      {
        kind: 'added',
        title: null,
        text: 'AI access can now change what is already there, if you turn it on for that agent: see the settings.',
      },
    ]);
  });

  it('gives nothing for notes that are not a changelog section', () => {
    expect(parseReleaseNotes(null)).toEqual([]);
    expect(parseReleaseNotes('See CHANGELOG.md.')).toEqual([]);
  });
});
