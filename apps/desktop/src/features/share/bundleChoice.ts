import type { BundleOffer } from '@/lib/ipc/share';

/** Room kept under the limit for the words around the text in the link (titles, numbers, quotes). */
const HEADROOM = 16 * 1024;

/** "12 KB", "1.2 MB": enough to tell what fits. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What goes into the link if `chosen` come along: the doc itself and each chosen doc. */
export function totalBytes(offer: BundleOffer, chosen: ReadonlySet<string>): number {
  return offer.docs.reduce(
    (sum, doc) => (chosen.has(doc.docId) ? sum + doc.bytes : sum),
    offer.mainBytes,
  );
}

/** Whether `chosen` fit in one link. */
export function fits(offer: BundleOffer, chosen: ReadonlySet<string>): boolean {
  return totalBytes(offer, chosen) + HEADROOM <= offer.maxBytes;
}

/** Every doc that can come along, in order, until the next one would not fit: those start ticked. */
export function defaultChoice(offer: BundleOffer): Set<string> {
  const chosen = new Set<string>();
  for (const doc of offer.docs) {
    const next = new Set(chosen).add(doc.docId);
    if (fits(offer, next)) chosen.add(doc.docId);
  }
  return chosen;
}
