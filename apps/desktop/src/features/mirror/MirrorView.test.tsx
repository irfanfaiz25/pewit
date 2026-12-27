import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { CameraAccess } from '@/lib/ipc/camera';
import { expectAccessible } from '@/test/a11y';
import { FACETIME, fakeWebcams, USB } from '@/test/webcam';
import { LONGEST_LOOK_MS, MirrorView } from './MirrorView';
import { useMirror } from './useMirror';

let access: CameraAccess;
let stopped: () => void;
const api = {
  access: vi.fn(() => Promise.resolve(access)),
  ask: vi.fn((): Promise<CameraAccess> => Promise.resolve('granted')),
  openSettings: vi.fn(() => Promise.resolve()),
  onStop: (callback: () => void) => {
    stopped = callback;
    return Promise.resolve(() => {});
  },
};

function Panel({ webcams }: { webcams: ReturnType<typeof fakeWebcams> }) {
  const mirror = useMirror(api);
  const [shown, setShown] = useState(true);
  return (
    <>
      <button onClick={() => mirror.setOpen(true)}>Look</button>
      <button onClick={() => setShown(false)}>Fold</button>
      <output>{mirror.asking ? 'asking' : ''}</output>
      {shown && mirror.open && <MirrorView mirror={mirror} api={api} webcams={webcams.api} />}
    </>
  );
}

async function openMirror(webcams = fakeWebcams()) {
  const user = userEvent.setup();
  const view = render(<Panel webcams={webcams} />);
  await user.click(screen.getByText('Look'));
  await act(async () => {});
  return { user, webcams, ...view };
}

describe('MirrorView', () => {
  beforeEach(async () => {
    access = 'granted';
    vi.clearAllMocks();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    await i18n.changeLanguage('en');
  });

  it('shows the person mirrored, with one way out and no choice of one camera', async () => {
    const { webcams } = await openMirror();
    const picture = screen.getByLabelText('You, as in a mirror');
    expect(picture).toHaveClass('-scale-x-100');
    expect((picture as HTMLVideoElement).muted).toBe(true);
    expect([...webcams.on]).toEqual(['mac']);
    expect(screen.queryByRole('button', { name: 'Choose a camera' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close the mirror' })).toHaveFocus();
    expectAccessible();
  });

  it.each<[string, (user: ReturnType<typeof userEvent.setup>, unmount: () => void) => unknown]>([
    ['its button', (user) => user.click(screen.getByRole('button', { name: 'Close the mirror' }))],
    ['Esc', (user) => user.keyboard('{Escape}')],
    ['the panel folding', (user) => user.click(screen.getByText('Fold'))],
    ['a lock, a sleep or a dark display', () => act(() => stopped())],
    ['the page going away', () => act(() => void window.dispatchEvent(new Event('pagehide')))],
    ['the window closing', (_user, unmount) => unmount()],
  ])('turns the camera off with %s', async (_way, leave) => {
    const { user, webcams, unmount } = await openMirror();
    expect(webcams.on.size).toBe(1);
    await leave(user, unmount);
    expect(webcams.on.size).toBe(0);
  });

  it('turns the camera off by itself when it was left open', async () => {
    vi.useFakeTimers();
    try {
      const webcams = fakeWebcams();
      render(<Panel webcams={webcams} />);
      fireEvent.click(screen.getByText('Look'));
      await act(async () => vi.advanceTimersByTimeAsync(LONGEST_LOOK_MS - 1000));
      expect(webcams.on.size).toBe(1);
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      expect(webcams.on.size).toBe(0);
      expect(screen.queryByRole('region', { name: 'Mirror' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the keyboard back to the button that opened it', async () => {
    const { user } = await openMirror();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Mirror' })).toBeNull();
    expect(screen.getByText('Look')).toHaveFocus();
  });

  it('asks only after its own sentence, and says that macOS has the keyboard', async () => {
    access = 'not_determined';
    let answer: (access: CameraAccess) => void = () => {};
    api.ask.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { user, webcams } = await openMirror();
    expect(screen.getByText(/Nothing is recorded, kept or sent/)).toBeInTheDocument();
    expect(api.ask).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Turn on the camera' }));
    expect(screen.getByText('asking')).toBeInTheDocument();
    await act(async () => answer('granted'));
    expect(screen.queryByText('asking')).toBeNull();
    expect(webcams.on.size).toBe(1);
  });

  it('shows the way to System Settings when the camera is refused', async () => {
    access = 'denied';
    const { user } = await openMirror();
    await user.click(screen.getByRole('button', { name: 'Open System Settings' }));
    expect(api.openSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('chooses another camera, and remembers it for the next look', async () => {
    const { user, webcams } = await openMirror(fakeWebcams([FACETIME, USB]));
    await user.click(screen.getByRole('button', { name: 'Choose a camera' }));
    await user.click(screen.getByRole('menuitemradio', { name: USB.name }));
    await act(async () => {});
    expect([...webcams.on]).toEqual(['usb']);
    await user.keyboard('{Escape}');
    expect(webcams.on.size).toBe(0);
    await user.click(screen.getByText('Look'));
    await act(async () => {});
    expect([...webcams.on]).toEqual(['usb']);
  });

  it('closes only the menu with the first Esc', async () => {
    const { user } = await openMirror(fakeWebcams([FACETIME, USB]));
    await user.click(screen.getByRole('button', { name: 'Choose a camera' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('region', { name: 'Mirror' })).toBeInTheDocument();
  });

  it('says every problem in words, in both languages', () => {
    const problems = ['denied', 'restricted', 'none', 'busy', 'gone', 'failed'];
    for (const lng of ['en', 'id']) {
      const words = problems.map((problem) => i18n.t(`mirror.problem.${problem}`, { lng }));
      expect(new Set(words).size).toBe(problems.length);
      expect(words.every((text) => !text.startsWith('mirror.'))).toBe(true);
    }
  });
});
