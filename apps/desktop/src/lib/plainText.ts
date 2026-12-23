/**
 * A line of Markdown as plain words, for the one-line previews of a list (D-139). Only the marks
 * are taken off; a mark left without its partner (a span broken over two lines) goes too.
 */
export function plainLine(line: string): string {
  return (
    line
      .trim()
      // Heading, quote, list and task markers at the start.
      .replace(/^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)+/, '')
      // [words](address) and ![words](address) read as their words.
      .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1')
      .replace(/\*\*|~~|`/g, '')
      .replace(/(^|[\s(])__(?=\S)|(?<=\S)__(?=$|[\s).,:;!?])/g, '$1')
      // Single * or _ only as a pair around words, so `2 * 3` and `snake_case` stay.
      .replace(/(^|[\s(])([*_])(?=\S)([^*_]*?\S)\2(?=$|[\s).,:;!?])/g, '$1$3')
      .trim()
  );
}
