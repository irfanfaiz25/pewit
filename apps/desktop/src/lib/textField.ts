/** Inputs that hold no text: a key pressed on them belongs to the list around them. */
const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color']);

/** Whether a key goes to a place where the person writes: keys like ⌘A are that field's own there. */
export function isTextField(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof Element && target.closest('[contenteditable="true"]') !== null;
}
