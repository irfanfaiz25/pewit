import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { ZoomApi } from '@/lib/ipc/zoom';
import { expectAccessible } from '@/test/a11y';
import { ZoomView } from './ZoomView';

const NAMES = ['When it was found', 'Now', 'Picture 3'];

function setup(patch: Partial<ZoomApi> = {}, names = NAMES) {
  const picture = vi.fn((at: number) => Promise.resolve(`data:image/png;base64,P${at}`));
  const api = {
    shown: vi.fn(() => Promise.resolve({ title: 'The total is wrong', names, at: 0 })),
    picture,
    close: vi.fn(() => Promise.resolve()),
    ...patch,
  } satisfies ZoomApi;
  return { api, picture, ...render(<ZoomView api={api} />) };
}

/** The picture of this name, loaded: a test page does not do that by itself. */
async function loaded(name: string) {
  const image = await screen.findByRole('img', { name });
  await waitFor(() => expect(image).toHaveAttribute('src'));
  Object.defineProperties(image, {
    naturalWidth: { value: 2560, configurable: true },
    naturalHeight: { value: 1440, configurable: true },
  });
  fireEvent.load(image);
  return image;
}
const status = () => screen.getByRole('status');

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
});

describe('the viewer', () => {
  it('says which picture it is and how large, and follows the keys', async () => {
    const { container } = setup();
    await loaded('When it was found');
    expect(status()).toHaveTextContent('When it was found, 50%');
    expect(screen.getByRole('main', { name: 'Pictures of “The total is wrong”' })).toHaveFocus();
    await userEvent.keyboard('{Meta>}={/Meta}');
    expect(status()).toHaveTextContent('75%');
    await userEvent.keyboard('0');
    expect(status()).toHaveTextContent('50%');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(status()).toHaveTextContent('100%');
    await userEvent.click(screen.getByRole('button', { name: 'Show all of it' }));
    expect(status()).toHaveTextContent('50%');
    await expectAccessible(container);
  });

  it('goes through the pictures and around, and closes at the one on show', async () => {
    const { api, picture } = setup();
    await loaded('When it was found');
    await userEvent.keyboard('+{ArrowRight}');
    // Another picture starts with all of it.
    await loaded('Now');
    expect(status()).toHaveTextContent('Now, 50%');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await loaded('Picture 3');
    expect(picture.mock.calls.map(([at]) => at)).toEqual([0, 1, 0, 2]);
    await userEvent.keyboard('{Escape}');
    expect(api.close).toHaveBeenCalledWith(2, true);
  });

  it('closes with Space, but not when that is for a button', async () => {
    const { api } = setup();
    await loaded('When it was found');
    act(() => screen.getByRole('button', { name: 'Zoom in' }).focus());
    await userEvent.keyboard(' ');
    expect(status()).toHaveTextContent('75%');
    expect(api.close).not.toHaveBeenCalled();
    act(() => screen.getByRole('main').focus());
    await userEvent.keyboard(' ');
    expect(api.close).toHaveBeenCalledWith(0, true);
  });

  it('does not stay on top when the person goes on somewhere else, and takes no keyboard back', async () => {
    const { api } = setup();
    await loaded('When it was found');
    fireEvent.blur(window);
    expect(api.close).toHaveBeenCalledWith(0, false);
  });

  it('says so when a picture cannot be opened, and the others still can', async () => {
    const picture = vi.fn((at: number) =>
      at === 0 ? Promise.reject({ code: 'not_found' }) : Promise.resolve('data:image/png;base64,A'),
    );
    setup({ picture });
    expect(await screen.findByText('The picture is gone')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    await loaded('Now');
    expect(screen.queryByText('The picture is gone')).toBeNull();
  });

  it('closes when there is nothing to show, and has no way to another picture with one', async () => {
    const { api, unmount } = setup({ shown: vi.fn(() => Promise.reject({ code: 'not_found' })) });
    await waitFor(() => expect(api.close).toHaveBeenCalledWith(0, true));
    unmount();
    setup({}, ['Picture']);
    await loaded('Picture');
    expect(screen.queryByRole('button', { name: 'Next picture' })).toBeNull();
    await userEvent.keyboard('{ArrowRight}');
    expect(status()).toHaveTextContent('Picture, 50%');
  });
});
