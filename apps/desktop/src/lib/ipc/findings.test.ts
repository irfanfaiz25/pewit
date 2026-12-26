import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tauriFindingCardApi, waitingFindingCardApi } from './findings';

const events = new Map<string, () => void>();
const stop = vi.fn();
const invoke = vi.fn<(command: string, args?: unknown) => Promise<unknown>>();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: unknown) => invoke(command, args),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, callback: () => void) => {
    events.set(name, callback);
    return Promise.resolve(stop);
  },
}));

const missing = { code: 'not_found', entity: 'finding' };

describe('a card that was made ahead', () => {
  beforeEach(() => {
    events.clear();
    invoke.mockReset();
    stop.mockClear();
  });

  it('waits until its finding is stored', async () => {
    invoke.mockRejectedValueOnce(missing).mockResolvedValue({ id: 'f1' });
    const found = waitingFindingCardApi.get('f1');
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(stop).not.toHaveBeenCalled();
    events.get('finding://stored')?.();
    expect(await found).toEqual({ id: 'f1' });
    expect(stop).toHaveBeenCalled();
  });

  it('does not wait when the finding came before the page', async () => {
    invoke.mockResolvedValue({ id: 'f1' });
    expect(await waitingFindingCardApi.get('f1')).toEqual({ id: 'f1' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe('the picture of a finding', () => {
  it('becomes an address of the kind the bytes say', async () => {
    invoke.mockResolvedValueOnce(new Uint8Array([0x89, 0x50]).buffer);
    expect(await tauriFindingCardApi.picture('f1', 'plain')).toMatch(/^data:image\/png;base64,/);
    invoke.mockResolvedValueOnce(new Uint8Array([0xff, 0xd8]).buffer);
    expect(await tauriFindingCardApi.picture('f1', 'thumb')).toMatch(/^data:image\/jpeg;base64,/);
  });
});
