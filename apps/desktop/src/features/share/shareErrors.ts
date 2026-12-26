import { errorMessageKey, type UiError } from '@/lib/ipc/data';

/** The message of a sharing failure. A text over the limit says so in sharing's own words. */
export function shareErrorKey(error: UiError): string {
  if (error.code === 'invalid' && error.field === 'body' && error.reason === 'too_long') {
    return 'share.errors.tooLarge';
  }
  // The other place that counts pictures is adding them to the tab, with another limit.
  if (error.code === 'invalid' && error.field === 'picture' && error.reason === 'too_many') {
    return 'share.findings.problem.too_many_pictures';
  }
  return errorMessageKey(error);
}
