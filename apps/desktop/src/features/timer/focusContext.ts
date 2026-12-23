import { createContext } from 'react';

export interface FocusTodo {
  id: string;
  title: string;
}

/**
 * "Focus on this" for a todo row (D-138). Given only by the notch panel, which can show the timer;
 * elsewhere the row does not offer it.
 */
export const FocusTodoContext = createContext<((todo: FocusTodo) => void) | undefined>(undefined);
