import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { markdownSupport } from './markdownSupport';
import { buildTableGrids, inlineNodes, parseTable, TableWidget } from './tableGrid';

describe('parseTable', () => {
  it('reads the header, the alignment and the rows', () => {
    const table = parseTable(
      '| Field | Meaning | N |\n|:---|:---:|---:|\n| a | b | 1 |\n| c | d | 2 |',
    );
    expect(table).toEqual({
      header: ['Field', 'Meaning', 'N'],
      align: ['left', 'center', 'right'],
      rows: [
        ['a', 'b', '1'],
        ['c', 'd', '2'],
      ],
    });
  });

  it('works without the outer pipes and with Windows line breaks', () => {
    expect(parseTable('a | b\r\n--- | ---\r\n1 | 2\r\n')).toEqual({
      header: ['a', 'b'],
      align: [null, null],
      rows: [['1', '2']],
    });
  });

  it('keeps an escaped pipe inside its cell', () => {
    const table = parseTable('| a | b |\n|---|---|\n| x \\| y | z |');
    expect(table?.rows).toEqual([['x | y', 'z']]);
  });

  it('pads a short row and cuts a long one', () => {
    const table = parseTable('| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |');
    expect(table?.rows).toEqual([
      ['1', ''],
      ['1', '2'],
    ]);
  });

  it('is not a table without a matching delimiter row', () => {
    expect(parseTable('| a | b |')).toBeNull();
    expect(parseTable('| a | b |\n| c | d |')).toBeNull();
    expect(parseTable('| a | b |\n|---|')).toBeNull();
    expect(parseTable('| a | b |\n|---|--x|')).toBeNull();
    expect(parseTable('')).toBeNull();
  });

  it('allows a table with a header and no body', () => {
    expect(parseTable('| a |\n|---|')?.rows).toEqual([]);
  });
});

describe('inlineNodes', () => {
  const render = (text: string) => {
    const box = document.createElement('div');
    box.append(...inlineNodes(text));
    return box;
  };

  it('styles bold, italic, strike, code and links, and keeps the words around them', () => {
    const box = render('a **b** *i* ~~s~~ `c` [site](https://x.example) z');
    expect(box.querySelector('strong')?.textContent).toBe('b');
    expect(box.querySelector('em')?.textContent).toBe('i');
    expect(box.querySelector('s')?.textContent).toBe('s');
    expect(box.querySelector('code')?.textContent).toBe('c');
    expect(box.querySelector('.cm-md-link')?.textContent).toBe('site');
    expect(box.textContent).toBe('a b i s c site z');
  });

  it('never turns text into markup', () => {
    const box = render('<img src=x onerror=alert(1)> <script>x</script> **<b>hi</b>**');
    expect(box.querySelector('img')).toBeNull();
    expect(box.querySelector('script')).toBeNull();
    expect(box.querySelectorAll('b')).toHaveLength(0);
    expect(box.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(box.querySelector('strong')?.textContent).toBe('<b>hi</b>');
  });

  it('is not a link at all: nothing can be clicked or followed', () => {
    const box = render('[go](javascript:alert(1))');
    expect(box.querySelector('a')).toBeNull();
    expect(box.querySelector('[href]')).toBeNull();
  });

  it('leaves plain text and empty text alone', () => {
    expect(render('plain words').textContent).toBe('plain words');
    expect(render('').childNodes).toHaveLength(0);
    expect(render('2 * 3 * 4').textContent).toBe('2 * 3 * 4');
  });
});

/** A state with the text, the cursor at `cursor`, and the syntax tree ready. */
function stateOf(text: string, cursor: number | [number, number]) {
  const state = EditorState.create({
    doc: text,
    selection: Array.isArray(cursor)
      ? EditorSelection.range(cursor[0], cursor[1])
      : EditorSelection.cursor(cursor),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

function grids(text: string, cursor: number | [number, number]) {
  const state = stateOf(text, cursor);
  const found: { from: number; to: number; block: boolean; widget: TableWidget }[] = [];
  buildTableGrids(state).between(0, text.length, (from, to, value) => {
    found.push({
      from,
      to,
      block: (value.spec as { block?: boolean }).block === true,
      widget: (value.spec as { widget: TableWidget }).widget,
    });
  });
  return found;
}

describe('buildTableGrids', () => {
  const table = '| a | b |\n|---|---|\n| 1 | 2 |';
  const text = `intro\n\n${table}\n\noutro`;
  const from = text.indexOf('| a');
  const to = from + table.length;

  it('replaces a table with a block grid when the cursor is elsewhere', () => {
    const [grid, ...rest] = grids(text, 0);
    expect(rest).toEqual([]);
    expect(grid).toMatchObject({ from, to, block: true });
    expect(grid?.widget.source).toBe(table);
  });

  it('shows the text instead while the cursor is in the table, or at either end of it', () => {
    for (const cursor of [from, from + 3, to])
      expect(grids(text, cursor), String(cursor)).toEqual([]);
  });

  it('shows the text while a selection touches the table', () => {
    expect(grids(text, [0, from + 1])).toEqual([]);
    expect(grids(text, [to - 1, text.length])).toEqual([]);
  });

  it('draws every table the cursor is not in', () => {
    const two = `${table}\n\nmiddle\n\n${table}`;
    expect(grids(two, two.indexOf('middle'))).toHaveLength(2);
    expect(grids(two, 2)).toHaveLength(1);
  });

  it('leaves a table that is inside a quote or a list as text', () => {
    expect(grids(`x\n\n> ${table.replaceAll('\n', '\n> ')}\n\ny`, 0)).toEqual([]);
    expect(grids(`x\n\n- item\n\n  ${table.replaceAll('\n', '\n  ')}\n\ny`, 0)).toEqual([]);
  });

  it('leaves text that only looks like a table alone', () => {
    expect(grids('x\n\n| a | b |\n| c | d |\n\ny', 0)).toEqual([]);
  });

  it('does not change the text of the document', () => {
    const state = stateOf(text, 0);
    buildTableGrids(state);
    expect(state.doc.toString()).toBe(text);
  });
});

describe('TableWidget', () => {
  const source = '| Name | Qty |\n|:--|--:|\n| **Tea** | 2 |\n| `x` | 10 |';
  const table = parseTable(source);
  if (!table) throw new Error('table');
  const widget = new TableWidget(source, table);

  it('draws a real table with header cells, body cells and alignment', () => {
    const dom = widget.toDOM({} as never);
    const grid = dom.querySelector('table');
    expect(grid).not.toBeNull();
    expect([...dom.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Name', 'Qty']);
    expect(dom.querySelector('th')?.getAttribute('scope')).toBe('col');
    expect(dom.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(dom.querySelector('td strong')?.textContent).toBe('Tea');
    expect(dom.querySelector('td code')?.textContent).toBe('x');
    expect(dom.querySelectorAll('.cm-md-align-right')).toHaveLength(3);
  });

  it('is equal to another widget of the same source only', () => {
    expect(widget.eq(new TableWidget(source, table))).toBe(true);
    expect(widget.eq(new TableWidget(`${source}\n| z | 1 |`, table))).toBe(false);
  });

  it('estimates its height from its rows, so the scroll does not jump', () => {
    expect(widget.estimatedHeight).toBe(3 * 34);
  });
});
