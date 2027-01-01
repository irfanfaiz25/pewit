import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShares } from '@/features/share/useShares';
import i18n from '@/lib/i18n';
import type { ItemsChanged } from '@/lib/ipc/data';
import type { Finding, FindingAction } from '@/lib/ipc/findings';
import type { Share, ShareApi } from '@/lib/ipc/share';
import { expectAccessible } from '@/test/a11y';
import { aFinding, aFindingsApi, aPicture } from '@/test/findings';
import { FindingsSection } from '../FindingsSection';
import { useFindings } from '../useFindings';

// Going through what is ready to check, against findings that live in memory and change as Pewit changes them.

function setup(start: Finding[], links: Partial<Share>[] = []) {
  let findings = start;
  let changed: (change: ItemsChanged) => void = () => {};
  const put = (id: string, patch: Partial<Finding>) => {
    findings = findings.map((one) => (one.id === id ? { ...one, ...patch } : one));
    changed({ entity: 'finding', ids: [id] });
    return findings.find((one) => one.id === id) as Finding;
  };
  const api = aFindingsApi({
    list: vi.fn(() => Promise.resolve(findings)),
    act: vi.fn((id: string, action: FindingAction) =>
      Promise.resolve(put(id, { state: action.do === 'close' ? 'done' : 'open' })),
    ),
    giveBack: vi.fn((id: string, note: string) =>
      Promise.resolve(put(id, { state: 'open', round: 2, returnNote: note })),
    ),
    actAll: vi.fn((ids: string[]) => {
      ids.forEach((id) => put(id, { state: 'open', round: 2 }));
      return Promise.resolve(ids);
    }),
    onChanged: vi.fn((callback: (change: ItemsChanged) => void) => {
      changed = callback;
      return Promise.resolve(() => {});
    }),
  });
  const sharesApi = {
    list: vi.fn(() => Promise.resolve(links as Share[])),
    enabled: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
    update: vi.fn((id: string) => Promise.resolve({ ...links[0], id, changed: false } as Share)),
  };
  function Harness({ space = 'work', open = true }: { space?: string; open?: boolean }) {
    const shares = useShares(sharesApi as unknown as ShareApi);
    const state = useFindings(api, space, open);
    return open ? (
      <FindingsSection
        state={state}
        space={{ id: space, name: 'Work' }}
        spaces={[]}
        shares={shares}
      />
    ) : null;
  }
  return {
    ...render(<Harness />),
    Harness,
    api,
    sharesApi,
    put: (id: string, p: Partial<Finding>) => act(() => void put(id, p)),
  };
}

const fixed = (id: string, over: Partial<Finding> = {}) =>
  aFinding({ id, title: `Finding ${id}`, state: 'fixed', markedBy: 'Budi', ...over });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const heading = (name: string) => screen.findByRole('heading', { name });
async function begin(count: number) {
  await userEvent.click(await screen.findByRole('button', { name: /^Ready to check,/ }));
  await userEvent.click(
    await screen.findByRole('button', { name: `Check ${count} finding${count === 1 ? '' : 's'}` }),
  );
}

describe('checking what is ready', () => {
  beforeEach(() => i18n.changeLanguage('en'));

  it('starts with what is urgent, and says so', async () => {
    setup([fixed('a'), fixed('b', { urgent: true })]);
    await begin(2);
    await heading('Finding b');
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    await userEvent.click(button('Skip'));
    await heading('Finding a');
    expect(screen.queryByText('Urgent')).toBeNull();
  });

  it('shows every line of what it should be, and gives a tall picture more height', async () => {
    setup([
      fixed('a', {
        expected: '1. Pay\n2. See it',
        pictures: [aPicture({ width: 1179, height: 2556 })],
      }),
    ]);
    await begin(1);
    const words = screen.getByText(/^Expected:/);
    expect(words.textContent).toBe('Expected: \n1. Pay\n2. See it');
    expect(words).toHaveClass('whitespace-pre-line');
    expect((await screen.findByAltText(/when it was found/)).closest('figure > div')).toHaveClass(
      'h-80',
    );
    expect(button('Take again')).toHaveClass('h-80');
  });

  it('goes through them one by one, saves each answer at once, and says what came of it', async () => {
    const { api, container } = setup([
      fixed('a', { expected: 'Rp125.000', pictures: [aPicture()] }),
      fixed('b'),
      fixed('c'),
      aFinding({ id: 'd', title: 'Still open' }),
    ]);
    await begin(3);
    expect(await heading('Finding a')).toHaveFocus();
    expect(screen.getByText('1 of 3 to check')).toBeInTheDocument();
    expect(screen.getByText('Expected: Rp125.000')).toBeInTheDocument();
    expect(screen.getByText('Fixed by Budi')).toBeInTheDocument();
    expect(await screen.findByAltText(/when it was found/)).toBeInTheDocument();
    expect(api.picture).toHaveBeenLastCalledWith('p1', 'shared');
    await expectAccessible(container);

    await userEvent.click(button('Done'));
    expect(await heading('Finding b')).toHaveFocus();
    expect(api.act).toHaveBeenCalledWith('a', { do: 'close' });

    await userEvent.click(button('Still wrong'));
    await userEvent.keyboard('On Safari only{Enter}');
    expect(api.giveBack).toHaveBeenCalledWith('b', 'On Safari only', []);
    await heading('Finding c');
    await userEvent.click(button('Skip'));

    expect(await heading('That was the last one')).toHaveFocus();
    expect(screen.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      '1 done',
      '1 still wrong',
      '1 skipped, still ready to check',
    ]);
    await expectAccessible(container);
    await userEvent.click(button('Back to the list'));
    expect(await screen.findByText('Finding c')).toBeInTheDocument();
  });

  it('Escape closes the field for the note and nothing else', async () => {
    const { api } = setup([fixed('a')]);
    await begin(1);
    await userEvent.click(button('Still wrong'));
    const field = screen.getByRole('textbox', { name: /What is still wrong/ });
    expect(field).toHaveFocus();
    // The panel folds on an Escape that nobody took.
    expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(false);
    expect(button('Done')).toBeInTheDocument();
    expect(api.giveBack).not.toHaveBeenCalled();
  });

  it('returns with a new picture, and offers to update the link that does not have it', async () => {
    const covered = aPicture({ marks: [{ kind: 'cover', x: 0, y: 0, w: 1, h: 1 } as never] });
    const { api, sharesApi } = setup(
      [fixed('a', { pictures: [covered] })],
      [{ id: 's1', kind: 'findings', itemId: 'work', state: 'active', changed: true } as Share],
    );
    await begin(1);
    await userEvent.click(button('Take again'));
    expect(await screen.findByAltText('Picture of “Finding a” now')).toBeInTheDocument();
    expect(screen.getByText(/What you covered is covered here too/)).toBeInTheDocument();
    await userEvent.click(button('Still wrong'));
    await userEvent.click(button('Return'));
    expect(api.giveBack).toHaveBeenCalledWith('a', '', ['p1']);
    await userEvent.click(await screen.findByRole('button', { name: 'Update link' }));
    expect(sharesApi.update).toHaveBeenCalledWith('s1');
    expect(screen.queryByText('That was the last one')).toBeNull();
  });

  it('takes the picture on show again, each for itself, and returns with those only', async () => {
    const steps = ['p1', 'p2', 'p3'].map((id) => aPicture({ id }));
    const { api, container } = setup([fixed('a', { pictures: steps })]);
    await begin(1);
    expect(await screen.findByText('When it was found, picture 1 of 3')).toBeInTheDocument();
    act(() => button('Picture 1 of 3').focus());
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(button('Picture 3 of 3')).toHaveFocus();
    await userEvent.click(button('Take picture 3 again'));
    expect(api.retake).toHaveBeenLastCalledWith('a', 'p3');
    expect(await screen.findByAltText('Picture of “Finding a” now')).toBeInTheDocument();
    await expectAccessible(container);

    // Another one is still as it was, and the order is not changed here.
    await userEvent.click(button('Picture 2 of 3'));
    expect(screen.queryByAltText('Picture of “Finding a” now')).toBeNull();
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}{Backspace}');
    expect(button('Picture 3 of 3, with a new picture')).toBeInTheDocument();
    await userEvent.click(button('Take picture 2 again'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await userEvent.click(button('Take picture 2 again'));
    await screen.findByAltText('Picture of “Finding a” now');

    await userEvent.click(button('Still wrong'));
    await userEvent.click(button('Return'));
    expect(api.giveBack).toHaveBeenCalledWith('a', '', ['p3', 'p2']);
  });

  it('looks closely at them as they were and as they are now, and stays at the last one', async () => {
    const steps = ['p1', 'p2'].map((id) => aPicture({ id }));
    const { api } = setup([fixed('a', { pictures: steps })]);
    await begin(1);
    await userEvent.click(await screen.findByRole('button', { name: 'Take picture 1 again' }));
    await screen.findByAltText('Picture of “Finding a” now');
    api.zoom.mockResolvedValueOnce({ at: 2, back: true });
    await userEvent.click(button('Zoom: Picture of “Finding a” now'));
    expect(api.zoom).toHaveBeenCalledWith(
      'a',
      'Finding a',
      [
        { name: 'When it was found, picture 1 of 2', look: { kind: 'stored', id: 'p1' } },
        { name: 'Now, picture 1', look: { kind: 'now', id: 'p1' } },
        { name: 'When it was found, picture 2 of 2', look: { kind: 'stored', id: 'p2' } },
      ],
      1,
    );
    expect(await screen.findByText('When it was found, picture 2 of 2')).toBeInTheDocument();

    // Once at a time, and what went wrong is said.
    api.zoom.mockRejectedValueOnce({ code: 'storage' });
    await userEvent.click(button('Zoom: Picture of “Finding a” when it was found'));
    expect(api.zoom.mock.lastCall?.[3]).toBe(2);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('a picture that was removed again does not go with it', async () => {
    const { api } = setup([fixed('a')]);
    await begin(1);
    await userEvent.click(button('Take a picture of it now'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await userEvent.click(button('Still wrong'));
    await userEvent.click(button('Return'));
    expect(api.giveBack).toHaveBeenCalledWith('a', '', []);
  });

  it('says why a picture was not taken, and nothing when the person let it go', async () => {
    const { api } = setup([fixed('a')]);
    await begin(1);
    api.retake.mockRejectedValueOnce('cancelled');
    await userEvent.click(button('Take a picture of it now'));
    await waitFor(() => expect(button('Done')).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    api.retake.mockRejectedValueOnce('permission_denied');
    await userEvent.click(button('Take a picture of it now'));
    expect(await screen.findByRole('alert')).toHaveTextContent('macOS must allow Pewit');
    await userEvent.click(button('Open System Settings'));
    expect(api.openPermission).toHaveBeenCalled();
    api.retake.mockRejectedValueOnce('capture_failed');
    await userEvent.click(button('Take a picture of it now'));
    expect(await screen.findByText(/could not be taken/)).toBeInTheDocument();
  });

  it('keeps the finding and the note when it could not be saved', async () => {
    const { api } = setup([fixed('a')]);
    await begin(1);
    await userEvent.click(button('Still wrong'));
    await userEvent.keyboard('No change');
    api.giveBack.mockRejectedValueOnce({ code: 'storage' });
    await userEvent.click(button('Return'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /What is still wrong/ })).toHaveValue('No change');
    expect(await heading('Finding a')).toBeInTheDocument();
  });

  it('says so when a developer took it back meanwhile, and goes on', async () => {
    const { put, api } = setup([fixed('a'), fixed('b')]);
    await begin(2);
    put('a', { state: 'open' });
    expect(await screen.findByText(/not ready to check any more/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await userEvent.click(button('Next'));
    await heading('Finding b');
    await userEvent.click(button('Done'));
    expect(await screen.findByText('1 taken back or changed')).toBeInTheDocument();
    expect(api.act).toHaveBeenCalledTimes(1);
  });

  it('is still there after the panel folded away, and only in its own Space', async () => {
    const { rerender, Harness } = setup([fixed('a'), fixed('b')]);
    await begin(2);
    await userEvent.click(button('Skip'));
    rerender(<Harness open={false} />);
    rerender(<Harness />);
    expect(await heading('Finding b')).toBeInTheDocument();
    rerender(<Harness space="home" />);
    await waitFor(() => expect(screen.queryByText('2 of 2 to check')).toBeNull());
    rerender(<Harness />);
    expect(await screen.findByText('2 of 2 to check')).toBeInTheDocument();
    await userEvent.click(button('Stop checking'));
    expect(await screen.findByRole('button', { name: 'Check 2 findings' })).toBeInTheDocument();
  });

  it('returns all of them only after asking', async () => {
    const { api } = setup([fixed('a'), fixed('b')]);
    await userEvent.click(await screen.findByRole('button', { name: /^Ready to check,/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Return all' }));
    expect(api.actAll).not.toHaveBeenCalled();
    await userEvent.click(button('Return'));
    expect(api.actAll).toHaveBeenCalledWith(['a', 'b'], { do: 'return', note: '' });
    await waitFor(() => expect(screen.queryByText('Finding a')).toBeNull());
  });

  it('asks for answers when the person looks, also when the panel comes back', async () => {
    const { api } = setup([fixed('a')]);
    await waitFor(() => expect(api.look).toHaveBeenCalledTimes(1));
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(api.look).toHaveBeenCalledTimes(2);
  });

  it('speaks Indonesian', async () => {
    await i18n.changeLanguage('id');
    setup([fixed('a')]);
    await userEvent.click(await screen.findByRole('button', { name: /^Siap dicek,/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cek 1 temuan' }));
    expect(await screen.findByText('1 dari 1 yang dicek')).toBeInTheDocument();
    expect(screen.getByText('Diperbaiki oleh Budi')).toBeInTheDocument();
  });
});
