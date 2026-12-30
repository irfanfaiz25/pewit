import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { CalendarEvent } from './generated/CalendarEvent';
import type { CalendarState } from './generated/CalendarState';

export type { CalendarAccess } from './generated/CalendarAccess';
export type { CalendarEvent } from './generated/CalendarEvent';
export type { CalendarState } from './generated/CalendarState';
export type { MeetingPrayer } from './generated/MeetingPrayer';

/**
 * "Next up" (Phase 17E, D-121): the next meetings from the Mac's calendars, read only, with a Join button. Off
 * until the person turns it on (the system asks for the Calendars permission then). Events are read when asked and
 * never kept. Times are milliseconds since the epoch.
 */
export interface CalendarApi {
  state(): Promise<CalendarState>;
  /** Turning it on asks macOS for permission; if refused the switch stays off and `access` says why. */
  enabledSet(enabled: boolean): Promise<CalendarState>;
  /** The events to show now; empty while off. */
  next(): Promise<CalendarEvent[]>;
  /** Opens the meeting link of an event (only the id is sent; Rust reads and checks the link). */
  join(id: string): Promise<boolean>;
  /** macOS says that the calendar changed, or the switch was used. */
  onChanged(callback: () => void): Promise<UnlistenFn>;
}

export const tauriCalendarApi: CalendarApi = {
  state: () => invoke('calendar_state'),
  enabledSet: (enabled) => invoke('calendar_enabled_set', { enabled }),
  next: () => invoke('calendar_next'),
  join: (id) => invoke('calendar_join', { id }),
  onChanged: (callback) => listen('calendar:changed', () => callback()),
};
