import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi } from '@/lib/ipc/data';
import { useDayChoices } from './dayChoices';

type Api = Pick<DataApi, 'todosParse'>;

describe('useDayChoices', () => {
  it('asks the parser of the quick add, once a day', async () => {
    const todosParse = vi.fn((text: string) =>
      Promise.resolve({ title: 'x', dueDate: `day of "${text}"`, dueTime: null, remind: false }),
    );
    const api = { todosParse } as unknown as Api;
    const { result, rerender } = renderHook(({ today }) => useDayChoices(api, today), {
      initialProps: { today: '2026-12-31' },
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        today: 'day of "x today"',
        tomorrow: 'day of "x tomorrow"',
        nextMonday: 'day of "x next week"',
        inAWeek: 'day of "x in 7 days"',
      }),
    );
    rerender({ today: '2026-12-31' });
    expect(todosParse).toHaveBeenCalledTimes(4);
    rerender({ today: '2027-01-01' });
    await waitFor(() => expect(todosParse).toHaveBeenCalledTimes(8));
  });

  it('has no words when they cannot be read; a date can still be typed', async () => {
    const todosParse = vi.fn(() => Promise.reject(new Error('no')));
    const api = { todosParse } as unknown as Api;
    const { result } = renderHook(() => useDayChoices(api, '2026-12-31'));
    await waitFor(() => expect(todosParse).toHaveBeenCalled());
    expect(result.current).toEqual({});
  });
});
