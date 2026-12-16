import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { CaptureCard } from './CaptureCard';
import type { CaptureController, CaptureState } from './useCapture';

function controller(state: CaptureState): CaptureController {
  return {
    state,
    start: () => Promise.resolve({ status: state.status }),
    dismiss: vi.fn(),
    copy: vi.fn(),
    openLink: vi.fn(),
    openSettings: vi.fn(),
  };
}

describe('CaptureCard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the recognized text, the QR link and the copy status', async () => {
    const capture = controller({
      status: 'done',
      outcome: {
        text: 'Payment failed\nError 4012',
        codes: [{ payload: 'https://pewit.dev/pay/INV-2041', symbology: 'QR' }],
        copied: 'text',
        recognizeMs: 380,
      },
    });
    const user = userEvent.setup();
    render(<CaptureCard capture={capture} />);

    expect(screen.getByRole('heading', { name: 'Text copied' })).toBeInTheDocument();
    expect(screen.getByText(/Error 4012/)).toBeInTheDocument();
    expect(screen.getByText('380 ms, on device')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open link' }));
    expect(capture.openLink).toHaveBeenCalledWith('https://pewit.dev/pay/INV-2041');
    await user.click(screen.getByRole('button', { name: 'Copy again' }));
    expect(capture.copy).toHaveBeenCalledWith('Payment failed\nError 4012');
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(capture.dismiss).toHaveBeenCalled();
  });

  it('only offers Open link for web addresses', () => {
    const capture = controller({
      status: 'done',
      outcome: {
        text: '',
        codes: [{ payload: 'WIFI:S:home;T:WPA;P:secret;;', symbology: 'QR' }],
        copied: 'code',
        recognizeMs: 200,
      },
    });
    render(<CaptureCard capture={capture} />);
    expect(screen.queryByRole('button', { name: 'Open link' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Link copied' })).toBeInTheDocument();
  });

  it('says so when nothing was found', () => {
    render(
      <CaptureCard
        capture={controller({
          status: 'done',
          outcome: { text: '', codes: [], copied: 'nothing', recognizeMs: 90 },
        })}
      />,
    );
    expect(screen.getByText('No text or QR code found in that area.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy again' })).not.toBeInTheDocument();
  });

  it('explains a missing permission and offers System Settings', async () => {
    const capture = controller({ status: 'error', code: 'permission_denied' });
    const user = userEvent.setup();
    render(<CaptureCard capture={capture} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Allow Screen Recording');
    // Development builds also explain that a terminal holds the permission when started from one.
    expect(screen.getByRole('alert')).toHaveTextContent('Started from a terminal?');
    await user.click(screen.getByRole('button', { name: 'Open System Settings' }));
    expect(capture.openSettings).toHaveBeenCalledOnce();
  });

  it('renders Indonesian messages', async () => {
    await i18n.changeLanguage('id');
    render(<CaptureCard capture={controller({ status: 'error', code: 'capture_failed' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Tangkapan layar gagal');
  });

  const done = (patch: Partial<Extract<CaptureState, { status: 'done' }>['outcome']> = {}) =>
    controller({
      status: 'done',
      outcome: { text: 'Invoice 2041', codes: [], copied: 'text', recognizeMs: 100, ...patch },
    });

  it('offers Make tasks for recognized text only', async () => {
    const onMakeTasks = vi.fn();
    const { unmount } = render(
      <CaptureCard capture={done({ text: '1. a\n2. b' })} onMakeTasks={onMakeTasks} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Make tasks' }));
    expect(onMakeTasks).toHaveBeenCalledWith('1. a\n2. b');
    unmount();

    render(
      <CaptureCard
        capture={done({ text: '', codes: [{ payload: 'x', symbology: 'QR' }] })}
        onMakeTasks={onMakeTasks}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Make tasks' })).toBeNull();
  });

  it('saves the text as a note and says so, once', async () => {
    const onSaveNote = vi.fn(() => Promise.resolve(true));
    render(<CaptureCard capture={done()} onSaveNote={onSaveNote} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save as note' }));
    expect(onSaveNote).toHaveBeenCalledWith('Invoice 2041');
    expect(await screen.findByText('Saved as a note')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save as note' })).toBeDisabled();
  });

  it('says when the note could not be saved, and lets the user try again', async () => {
    const onSaveNote = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<CaptureCard capture={done()} onSaveNote={onSaveNote} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save as note' }));
    expect(await screen.findByText('The note could not be saved.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save as note' }));
    expect(await screen.findByText('Saved as a note')).toBeInTheDocument();
  });

  it('offers to save a QR payload when there is no text, and nothing when nothing was found', () => {
    const onSaveNote = vi.fn();
    const { rerender } = render(
      <CaptureCard
        capture={done({ text: '', codes: [{ payload: 'WIFI:S:home;', symbology: 'QR' }] })}
        onSaveNote={onSaveNote}
      />,
    );
    expect(screen.getByRole('button', { name: 'Save as note' })).toBeInTheDocument();
    rerender(
      <CaptureCard capture={done({ text: '', copied: 'nothing' })} onSaveNote={onSaveNote} />,
    );
    expect(screen.queryByRole('button', { name: 'Save as note' })).toBeNull();
  });

  it('says a capture was read but not copied when auto-copy is off', () => {
    render(<CaptureCard capture={done({ copied: 'skipped' })} />);
    expect(screen.getByRole('heading', { name: 'Read, not copied' })).toBeInTheDocument();
    // Copy is still one click away.
    expect(screen.getByRole('button', { name: 'Copy again' })).toBeInTheDocument();
  });

  it('offers Try again after a failure, and starts a new capture', async () => {
    const capture = {
      ...controller({ status: 'error', code: 'permission_denied' }),
      start: vi.fn(),
    };
    render(<CaptureCard capture={capture} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(capture.start).toHaveBeenCalled();
  });

  it('has no Try again for a link that cannot be opened', () => {
    render(<CaptureCard capture={controller({ status: 'error', code: 'unsafe_link' })} />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
