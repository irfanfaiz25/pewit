import { describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import type { CaptureOutcome } from '@/lib/ipc/capture';
import { copyNotice, isWebLink } from './notice';

const outcome = (over: Partial<CaptureOutcome>): CaptureOutcome => ({
  text: 'Payment failed\nfor order 2041',
  codes: [],
  copied: 'text',
  recognizeMs: 200,
  ...over,
});

describe('copyNotice', () => {
  it('says that text was copied, with its first line', async () => {
    await i18n.changeLanguage('en');
    expect(copyNotice(outcome({}), i18n.t)).toEqual({
      title: 'Text copied',
      detail: 'Payment failed',
    });
  });

  it('skips empty lines and cuts a very long first line', async () => {
    await i18n.changeLanguage('en');
    const notice = copyNotice(outcome({ text: `\n\n  ${'a'.repeat(500)}` }), i18n.t);
    expect(notice?.detail).toHaveLength(120);
  });

  it('speaks the language of the page', async () => {
    await i18n.changeLanguage('id');
    expect(copyNotice(outcome({}), i18n.t)?.title).toBe(i18n.t('capture.copied.text'));
    expect(i18n.t('capture.copied.text')).not.toBe('Text copied');
  });

  it('describes a copied code by what the code holds', async () => {
    await i18n.changeLanguage('en');
    const notice = copyNotice(
      outcome({
        text: '',
        copied: 'code',
        codes: [{ payload: 'WIFI:S:Office;P:secret;;', symbology: 'QR' }],
      }),
      i18n.t,
    );
    expect(notice).toEqual({ title: 'Link copied', detail: 'WIFI:S:Office;P:secret;;' });
  });

  it('leaves the panel to anything that needs a decision', async () => {
    await i18n.changeLanguage('en');
    // Not copied: auto-copy is off, or nothing was found.
    expect(copyNotice(outcome({ copied: 'skipped' }), i18n.t)).toBeNull();
    expect(copyNotice(outcome({ copied: 'nothing', text: '' }), i18n.t)).toBeNull();
    // A web link can be opened from the panel.
    const link = { payload: 'https://pewit.dev', symbology: 'QR' };
    expect(copyNotice(outcome({ codes: [link] }), i18n.t)).toBeNull();
  });
});

describe('isWebLink', () => {
  it('accepts only plain http and https links', () => {
    expect(isWebLink('https://pewit.dev/a?b=1')).toBe(true);
    expect(isWebLink('http://example.com')).toBe(true);
    expect(isWebLink('javascript:alert(1)')).toBe(false);
    expect(isWebLink('https://a b')).toBe(false);
    expect(isWebLink('see https://pewit.dev')).toBe(false);
  });
});
