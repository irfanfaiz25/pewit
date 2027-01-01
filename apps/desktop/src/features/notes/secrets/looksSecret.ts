/**
 * Finds what looks like a password in a note, to offer to hide it (D-200). It runs on the Mac when a note is closed. It
 * rather misses one than asks about a shopping list.
 */

/** Keys whose form says what they are. */
const KNOWN: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b[srp]k_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];

const LABEL =
  /(?:^|[^\p{L}\p{N}])(password|passwd|pwd|pass|passphrase|passcode|kata ?sandi|sandi|pin|token|api[ _-]?key|secret|secret[ _-]?key|client[ _-]?secret|access[ _-]?key|private[ _-]?key|kunci api)(?:[ \t]+(?:wifi|wi-fi|admin|root|email|server|db|database))?[*_`]*[ \t]*[:=][*_]*[ \t]*(.+)$/iu;

/** Labels after which one plain word is a password already. */
const PASSWORD = /^(?:pass|pwd|kata|sandi)/i;
const PIN = /^(?:pin|passcode)$/i;
/** Words that stand after "password:" and are none. */
const NONE = new Set(
  (
    'none empty blank same unknown changed required optional missing expired reset todo tbd ask forgot secret hidden ' +
    'kosong tidak belum sama lupa berubah wajib opsional hilang tanya rahasia ganti sudah nanti null undefined true false'
  ).split(' '),
);

/** Letters and digits together, a sign inside, or capitals inside: not how a word is written. */
function mixed(value: string): boolean {
  const letters = /\p{L}/u.test(value);
  const digits = /\d/.test(value);
  return (letters && digits) || /[!@#$%^&*+=?]/.test(value) || /\p{Ll}\p{Lu}/u.test(value);
}

function labelled(line: string): string | null {
  const match = LABEL.exec(line);
  const label = match?.[1] ?? '';
  const words = (match?.[2] ?? '').trim().split(/\s+/);
  const value = (words[0] ?? '').replace(/^["'`]+|["'`,;]+$/g, '');
  const alone = words.length === 1;
  if (!value || /^(?:https?:\/\/|\{\{|<|\[|•)/i.test(value)) return null;
  if (PIN.test(label)) return /^\d{4,8}$/.test(value) && alone ? value : null;
  if (value.length < 4 || NONE.has(value.toLowerCase())) return null;
  if (value.length >= 6 && mixed(value)) return value;
  return alone && PASSWORD.test(label) && !/^\d{1,3}$/.test(value) ? value : null;
}

/** Each thing that looks like a password, once, longest first (so a part of one never breaks another). */
export function looksSecret(text: string): string[] {
  const found = new Set<string>();
  let rest = text;
  for (const form of KNOWN) {
    for (const match of text.matchAll(form)) {
      found.add(match[0]);
      rest = rest.replaceAll(match[0], ' ');
    }
  }
  for (const line of rest.split('\n')) {
    const value = labelled(line);
    if (value) found.add(value);
  }
  return [...found].sort((a, b) => b.length - a.length);
}
