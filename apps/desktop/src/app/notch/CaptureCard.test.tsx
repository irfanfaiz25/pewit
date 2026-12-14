import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { CaptureCard } from './CaptureCard';
import type { CaptureController, CaptureState } from './useCapture';

function controller(state: CaptureState): CaptureController {
  return {
    state,
    start: () => Promise.resolve(state.status),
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
});
