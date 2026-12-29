import { vi } from 'vitest';
import type { CalendarApi, CalendarEvent, CalendarState } from '@/lib/ipc/calendar';
import type { Calendar } from './useCalendar';

export const NOW = 1_800_000_000_000;
const MIN = 60_000;

export const granted: CalendarState = { enabled: true, access: 'granted' };

export function event(patch: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'e1|1',
    title: 'Design review',
    startMs: NOW + 12 * MIN,
    endMs: NOW + 42 * MIN,
    canJoin: true,
    prayers: [],
    ...patch,
  };
}

export function calendar(patch: Partial<Calendar> = {}): Calendar {
  return {
    state: granted,
    events: [],
    now: NOW,
    failed: false,
    busy: false,
    setEnabled: vi.fn(() => Promise.resolve()),
    join: vi.fn(() => Promise.resolve()),
    reload: vi.fn(),
    ...patch,
  };
}

export function api(patch: Partial<CalendarApi> = {}): CalendarApi {
  return {
    state: vi.fn(() => Promise.resolve(granted)),
    enabledSet: vi.fn(() => Promise.resolve(granted)),
    next: vi.fn(() => Promise.resolve([event()])),
    join: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
    ...patch,
  };
}
