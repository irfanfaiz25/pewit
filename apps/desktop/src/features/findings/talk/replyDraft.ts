const PREFIX = 'pewit.reply.';

/**
 * A reply that is being written, kept on this Mac until it is sent or cancelled (D-187): the panel closes by itself, and the
 * same reply can go on in the card.
 */
export function readReply(findingId: string): string {
  try {
    return window.localStorage.getItem(PREFIX + findingId) ?? '';
  } catch {
    return '';
  }
}

/** An empty text is none. */
export function keepReply(findingId: string, text: string): void {
  try {
    if (text.trim() === '') window.localStorage.removeItem(PREFIX + findingId);
    else window.localStorage.setItem(PREFIX + findingId, text);
  } catch {
    // It lasts as long as the field.
  }
}
