import { describe, expect, it } from 'vitest';
import { linkLabel, linkify, linksIn, webUrl } from './linkify';

const links = (text: string) =>
  linkify(text)
    .filter((part) => part.kind === 'link')
    .map((part) => (part.kind === 'link' ? [part.text, part.url] : []));

describe('linkify', () => {
  it('keeps plain text as one part', () => {
    expect(linkify('call the vendor')).toEqual([{ kind: 'text', text: 'call the vendor' }]);
    expect(linkify('')).toEqual([]);
  });

  it('finds http, https and www addresses', () => {
    expect(links('see https://example.com/a?b=1#c now')).toEqual([
      ['https://example.com/a?b=1#c', 'https://example.com/a?b=1#c'],
    ]);
    expect(links('http://pewit.app')).toEqual([['http://pewit.app', 'http://pewit.app/']]);
    expect(links('go to www.example.com.')).toEqual([
      ['www.example.com', 'https://www.example.com/'],
    ]);
  });

  it('leaves the punctuation of the sentence out', () => {
    expect(links('Read https://a.io/x, then https://b.io/y!')).toEqual([
      ['https://a.io/x', 'https://a.io/x'],
      ['https://b.io/y', 'https://b.io/y'],
    ]);
    expect(links('(see https://a.io/x)')).toEqual([['https://a.io/x', 'https://a.io/x']]);
    expect(links('https://en.wikipedia.org/wiki/Lapwing_(bird)')).toEqual([
      [
        'https://en.wikipedia.org/wiki/Lapwing_(bird)',
        'https://en.wikipedia.org/wiki/Lapwing_(bird)',
      ],
    ]);
  });

  it('gives back every character, so the text reads the same', () => {
    const text = 'a https://x.io/1. b www.y.io (https://z.io) c';
    expect(
      linkify(text)
        .map((part) => part.text)
        .join(''),
    ).toBe(text);
  });

  it('ignores what is not a web address', () => {
    expect(links('javascript:alert(1) and file:///etc/passwd')).toEqual([]);
    expect(links('mailto:a@b.co ftp://a.io')).toEqual([]);
    expect(links('http://localhost:3000 and www.')).toEqual([]);
    expect(links('notahttps://a.io')).toEqual([]);
  });
});

describe('webUrl', () => {
  it('accepts only http(s) with a dotted host', () => {
    expect(webUrl('https://a.io')).toBe('https://a.io/');
    expect(webUrl('www.a.io')).toBe('https://www.a.io/');
    expect(webUrl('https://a.')).toBeNull();
    expect(webUrl(`https://a.io/${'x'.repeat(3000)}`)).toBeNull();
  });
});

describe('linksIn', () => {
  it('lists each address once, in reading order', () => {
    expect(linksIn('https://a.io and https://b.io', null, 'again https://a.io')).toEqual([
      'https://a.io/',
      'https://b.io/',
    ]);
  });
});

describe('linkLabel', () => {
  it('drops the scheme, www and a lone slash, and cuts long ones', () => {
    expect(linkLabel('https://www.example.com/')).toBe('example.com');
    expect(linkLabel('http://a.io/docs/x')).toBe('a.io/docs/x');
    expect(linkLabel(`https://a.io/${'x'.repeat(60)}`, 20)).toHaveLength(20);
  });
});
