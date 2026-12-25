import { COUNT_LIMIT } from '@/components/ui/FindBar';

/** Elements whose text runs on; any other element ends a run, so no match goes from one paragraph into the next. */
const INLINE = new Set([
  'A',
  'B',
  'CODE',
  'DEL',
  'EM',
  'I',
  'MARK',
  'S',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
]);

/** Lower case, one unit for one unit, so a place in the folded text is the same place in the page. */
function fold(text: string): string {
  let folded = '';
  for (const unit of text.split('')) {
    const lower = unit.toLowerCase();
    folded += lower.length === 1 ? lower : unit;
  }
  return folded;
}

function blockOf(node: Node): Element | null {
  let element = node.parentElement;
  while (element && INLINE.has(element.tagName)) element = element.parentElement;
  return element;
}

/**
 * Where `query` stands in a rendered page, in reading order. A match may run through bold text or a link. Up to one more
 * than can be counted.
 */
export function rangesOf(root: HTMLElement, query: string): Range[] {
  const wanted = fold(query);
  if (wanted === '') return [];
  const nodes: { node: globalThis.Text; start: number }[] = [];
  let text = '';
  let block: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as globalThis.Text;
    const own = blockOf(node);
    // A break no query can hold.
    if (own !== block) text += '\0';
    block = own;
    nodes.push({ node, start: text.length });
    text += fold(node.data);
  }

  const ranges: Range[] = [];
  let first = 0;
  let at = text.indexOf(wanted);
  while (at >= 0 && ranges.length <= COUNT_LIMIT) {
    const end = at + wanted.length;
    while ((nodes[first + 1]?.start ?? Infinity) <= at) first += 1;
    let last = first;
    while ((nodes[last + 1]?.start ?? Infinity) < end) last += 1;
    const [from, to] = [nodes[first], nodes[last]];
    if (from && to) {
      const range = document.createRange();
      range.setStart(from.node, at - from.start);
      range.setEnd(to.node, end - to.start);
      ranges.push(range);
    }
    at = text.indexOf(wanted, end);
  }
  return ranges;
}
