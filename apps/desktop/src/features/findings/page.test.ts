import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { aFinding } from '@/test/findings';
import { agentText } from './agentText';
import { matches } from './groups';
import { canOpen, detailsOf, offerFrom, shortAddress } from './page';

describe('the page of a finding', () => {
  beforeEach(() => i18n.changeLanguage('en'));

  it('reads the offer of a card, and nothing it does not know', () => {
    const offer = (query: string) => offerFrom(new URLSearchParams(query));
    expect(offer('browser=dia&access=ask')).toEqual({ browser: 'dia', access: 'ask' });
    expect(offer('browser=safari&access=denied')).toEqual({ browser: 'safari', access: 'denied' });
    for (const query of [
      '',
      'browser=dia',
      'browser=firefox&access=ask',
      'browser=toString&access=ask',
      'browser=dia&access=allowed',
    ]) {
      expect(offer(query)).toBeNull();
    }
  });

  it('opens only web addresses', () => {
    expect(canOpen('https://shop.test/a')).toBe(true);
    expect(canOpen('HTTP://localhost:3000')).toBe(true);
    for (const address of [
      '',
      'shop.test',
      'javascript:alert(1)',
      'file:///a',
      'https://',
      ' https://a',
    ]) {
      expect(canOpen(address)).toBe(false);
    }
  });

  it('is short in the list', () => {
    expect(shortAddress('https://www.shop.test/cart/')).toBe('shop.test/cart');
    expect(shortAddress('Settings, second page')).toBe('Settings, second page');
    expect(detailsOf({ pageTitle: '', system: 'macOS 26.2' })).toBe('macOS 26.2');
  });

  it('is found by the search and is in the text for an agent', () => {
    const finding = aFinding({
      address: 'https://shop.test/cart',
      pageTitle: 'Cart\nof Ana',
      system: 'macOS 26.2',
    });
    expect(matches(finding, 'shop cart')).toBe(true);
    const text = agentText([finding, aFinding()], 'Work', i18n.t);
    expect(text).toContain('Address: https://shop.test/cart');
    expect(text).toContain('Page title: Cart of Ana');
    expect(text).toContain('System: macOS 26.2');
    expect(text.match(/Address:/g)).toHaveLength(1);
  });
});
