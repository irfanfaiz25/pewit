/**
 * The line break a file uses, when it is not the usual one. CodeMirror reads every kind of line
 * break but writes `\n`, so without this a Windows file (`\r\n`) would silently turn into a Unix
 * file the first time it is saved. Returns undefined for `\n` (and for an empty file).
 */
export function detectLineSeparator(text: string): '\r\n' | '\r' | undefined {
  if (text.includes('\r\n')) return '\r\n';
  if (text.includes('\r') && !text.includes('\n')) return '\r';
  return undefined;
}
