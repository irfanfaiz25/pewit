import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './sanitize';

/** The cleaned HTML as a document, to ask what is in it. */
function parse(html: string) {
  const root = document.createElement('div');
  root.innerHTML = sanitizeHtml(html);
  return root;
}

describe('sanitizeHtml: what must never get through', () => {
  const attacks: Record<string, string> = {
    script: '<script>alert(1)</script>',
    'script in svg': '<svg><script>alert(1)</script></svg>',
    'img onerror': '<img src=x onerror=alert(1)>',
    'svg onload': '<svg onload=alert(1)></svg>',
    'body onload': '<body onload=alert(1)>hi</body>',
    iframe: '<iframe src="https://evil.example"></iframe>',
    'iframe srcdoc': '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    object: '<object data="x.swf"></object>',
    embed: '<embed src="x.swf">',
    form: '<form action="https://evil.example"><input name=a><button>go</button></form>',
    style: '<style>body{background:url(https://evil.example/x)}</style>',
    link: '<link rel=stylesheet href="https://evil.example/x.css">',
    meta: '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    base: '<base href="https://evil.example/">',
    math: '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    'js link': '<a href="javascript:alert(1)">x</a>',
    'js link with tabs': '<a href="java\tscript:alert(1)">x</a>',
    'js link upper': '<a href="JaVaScRiPt:alert(1)">x</a>',
    'vbscript link': '<a href="vbscript:msgbox(1)">x</a>',
    'data link': '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    'file link': '<a href="file:///etc/passwd">x</a>',
    'app link': '<a href="x-apple.systempreferences:foo">x</a>',
    'event on link': '<a href="https://ok.example" onclick="alert(1)" onmouseover="alert(2)">x</a>',
    'inline style': '<p style="background:url(https://evil.example/x)">x</p>',
    formaction: '<input type=submit formaction="https://evil.example">',
    srcset: '<img srcset="https://evil.example/x.png 1x" src="data:image/png;base64,AAAA">',
    'remote image': '<img src="https://evil.example/pixel.png">',
    'protocol-relative image': '<img src="//evil.example/pixel.png">',
    'svg image':
      '<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+">',
    'html image': '<img src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">',
    'text input': '<input type="text" value="x">',
    'nested mutation':
      '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
    'comment trick': '<!--><img src=x onerror=alert(1)>-->',
  };

  for (const [name, attack] of Object.entries(attacks)) {
    it(`removes the danger from: ${name}`, () => {
      const html = sanitizeHtml(attack);
      const root = parse(attack);
      expect(html.toLowerCase(), html).not.toMatch(/\bon\w+\s*=/);
      expect(html.toLowerCase()).not.toContain('<script');
      expect(html.toLowerCase()).not.toContain('javascript:');
      expect(
        root.querySelector(
          'script,style,iframe,frame,object,embed,form,link,meta,base,svg,math,button,textarea,select',
        ),
      ).toBeNull();
      expect(root.querySelector('[style],[srcset],[formaction],[action]')).toBeNull();
      for (const link of root.querySelectorAll('a[href]')) {
        expect(link.getAttribute('href')).toMatch(/^(https?:|mailto:)/i);
      }
      for (const image of root.querySelectorAll('img')) {
        expect(image.getAttribute('src')).toMatch(/^data:image\/(png|jpeg|gif|webp);base64,/i);
      }
      for (const input of root.querySelectorAll('input')) {
        expect(input.getAttribute('type')).toBe('checkbox');
        expect(input.hasAttribute('disabled')).toBe(true);
      }
    });
  }
});

describe('sanitizeHtml: what is kept', () => {
  it('keeps text, structure and formatting', () => {
    const root = parse(
      '<h1>Title</h1><p>a <strong>b</strong> <em>c</em> <s>d</s> <code>e</code></p><blockquote>q</blockquote><ul><li>x</li></ul><pre><code>1 &lt; 2</code></pre><hr>',
    );
    expect(root.querySelector('h1')?.textContent).toBe('Title');
    expect(root.querySelector('strong')?.textContent).toBe('b');
    expect(root.querySelector('blockquote')).not.toBeNull();
    expect(root.querySelector('pre code')?.textContent).toBe('1 < 2');
    expect(root.querySelector('hr')).not.toBeNull();
  });

  it('keeps tables', () => {
    const root = parse(
      '<table><thead><tr><th>a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>',
    );
    expect(root.querySelectorAll('th, td')).toHaveLength(2);
  });

  it('keeps web and mail links, and makes them safe to follow', () => {
    const root = parse(
      '<a href="https://example.com/x?y=1" target="_blank">a</a><a href="mailto:a@b.c">m</a>',
    );
    const [web, mail] = root.querySelectorAll('a');
    expect(web?.getAttribute('href')).toBe('https://example.com/x?y=1');
    expect(web?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(web?.hasAttribute('target')).toBe(false);
    expect(mail?.getAttribute('href')).toBe('mailto:a@b.c');
  });

  it('keeps the words of a link whose address is not allowed, as plain text', () => {
    const root = parse('<a href="other.md">other doc</a><a href="../up.md">up</a>');
    expect(root.textContent).toBe('other docup');
    expect(root.querySelector('a[href]')).toBeNull();
  });

  it('keeps small embedded images and shows a remote one as its description', () => {
    const root = parse(
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="ok"><img src="https://evil.example/x.png" alt="a chart">',
    );
    expect(root.querySelectorAll('img')).toHaveLength(1);
    expect(root.textContent).toBe('a chart');
  });

  it('keeps checkboxes but only as disabled checkboxes', () => {
    const root = parse(
      '<input type="checkbox" checked onclick="alert(1)" name="x"><input type="checkbox">',
    );
    const boxes = root.querySelectorAll('input');
    expect(boxes).toHaveLength(2);
    expect([...boxes].map((box) => box.hasAttribute('checked'))).toEqual([true, false]);
    expect([...boxes].every((box) => box.hasAttribute('disabled'))).toBe(true);
    expect(boxes[0]?.hasAttribute('onclick')).toBe(false);
    expect(boxes[0]?.hasAttribute('name')).toBe(false);
  });

  it('returns an empty string for nothing', () => {
    expect(sanitizeHtml('')).toBe('');
  });

  describe('anchors', () => {
    const doc = '<h2 id="user-content-goals">Goals</h2><p><a href="#goals">see goals</a></p>';

    it('keeps our heading ids and links to them', () => {
      const root = parse(doc);
      expect(root.querySelector('h2')?.id).toBe('user-content-goals');
      const link = root.querySelector('a');
      expect(link?.getAttribute('href')).toBe('#goals');
      expect(link?.hasAttribute('rel')).toBe(false);
    });

    it('drops them when the HTML leaves the page, keeping the words', () => {
      const root = document.createElement('div');
      root.innerHTML = sanitizeHtml(doc, { anchors: false });
      expect(root.querySelector('[id]')).toBeNull();
      expect(root.querySelector('a[href]')).toBeNull();
      expect(root.textContent).toBe('Goalssee goals');
    });

    it('never lets a heading take an id that is not ours', () => {
      for (const id of ['root', 'location', 'x', 'user-content', 'User-Content-a']) {
        const root = parse(`<h2 id="${id}">h</h2>`);
        expect(root.querySelector('[id]')?.id ?? null, id).toBe(null);
      }
      expect(parse('<h2 id="user-content-a">h</h2>').querySelector('h2')?.id).toBe(
        'user-content-a',
      );
    });

    it('still refuses a link to a place that is not on this page', () => {
      const root = parse(
        '<a href="#a b">x</a><a href="javascript:alert(1)#x">y</a><a href="//evil.example#x">z</a>',
      );
      expect(root.querySelector('a[href]')).toBeNull();
    });
  });
});
