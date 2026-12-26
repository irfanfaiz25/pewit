// The viewer is a public page, so it speaks English and Indonesian like the app (AGENTS.md, rule 6). The
// language comes from the browser; there is no setting and nothing is stored.

import type { Size, Theme } from './prefs';
import type { CalloutKind } from './render';
import type { ListStrings } from './list';

export interface Strings {
  opening: string;
  goneTitle: string;
  goneBody: string;
  incompleteTitle: string;
  incompleteBody: string;
  offlineTitle: string;
  offlineBody: string;
  errorTitle: string;
  errorBody: string;
  /** The link is of a newer kind than this page knows. */
  newerTitle: string;
  newerBody: string;
  /** A list of findings whose pictures are still being sent. */
  preparingTitle: string;
  preparingBody: string;
  endsOn: (date: string) => string;
  sharedWith: string;
  report: string;
  taskDone: string;
  taskTodo: string;
  notShared: string;
  table: string;
  copy: string;
  copyCode: string;
  copied: string;
  copyFailed: string;
  onThisPage: string;
  bundle: string;
  updated: (date: string) => string;
  readTime: (minutes: number) => string;
  progress: (done: number, total: number) => string;
  callouts: Record<CalloutKind, string>;
  tools: string;
  export: string;
  exportPdf: string;
  exportPdfHint: string;
  exportMarkdown: string;
  exportMarkdownHint: string;
  exportNoPrint: string;
  theme: string;
  themes: Record<Theme, string>;
  textSize: string;
  sizes: Record<Size, string>;
  /** The page of a shared list of todos (13E). */
  list: ListStrings;
}

const en: Strings = {
  opening: 'Opening…',
  goneTitle: 'This link is no longer active',
  goneBody: 'It has ended, or its owner took it back.',
  incompleteTitle: 'This link is incomplete',
  incompleteBody: 'Part of the address is missing. Ask for the whole link again.',
  offlineTitle: 'No connection',
  offlineBody: 'Check your internet connection and reload this page.',
  errorTitle: 'Something went wrong',
  errorBody: 'The link could not be loaded. Try again in a moment.',
  newerTitle: 'This page is out of date',
  newerBody: 'The link is newer than this page. Reload it to see what was shared.',
  preparingTitle: 'Almost ready',
  preparingBody: 'The pictures are still on their way. Reload this page in a moment.',
  endsOn: (date) => `This link ends on ${date}.`,
  sharedWith: 'Shared with Pewit. Only people with the link can read this.',
  report: 'Report this link',
  taskDone: 'Done: ',
  taskTodo: 'To do: ',
  notShared: 'Not shared with this link',
  table: 'Table',
  copy: 'Copy',
  copyCode: 'Copy code',
  copied: 'Copied',
  copyFailed: 'Could not copy. The code is selected: press Ctrl or ⌘ + C.',
  onThisPage: 'On this page',
  bundle: 'Docs in this link',
  updated: (date) => `Updated ${date}`,
  readTime: (minutes) => `${minutes} min read`,
  progress: (done, total) => `${done} of ${total} done`,
  callouts: {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
  },
  tools: 'Page options',
  export: 'Export',
  exportPdf: 'PDF',
  exportPdfHint: 'In the print window, choose “Save as PDF”',
  exportMarkdown: 'Markdown (.md)',
  exportMarkdownHint: 'The text, to edit in another app',
  exportNoPrint:
    'This browser cannot make a PDF. Open the link in Safari, Chrome or another browser and try again.',
  theme: 'Theme',
  themes: { system: 'Auto', light: 'Light', dark: 'Dark' },
  textSize: 'Text size',
  sizes: { small: 'Small text', medium: 'Normal text', large: 'Large text' },
  list: {
    groups: {
      overdue: 'Overdue',
      today: 'Today',
      tomorrow: 'Tomorrow',
      none: 'No date',
      done: 'Done',
    },
    starred: 'Starred',
    hideDone: 'Hide done',
    count: (total) => (total === 1 ? '1 to-do' : `${total} to-dos`),
  },
};

const id: Strings = {
  opening: 'Membuka…',
  goneTitle: 'Tautan ini tidak aktif lagi',
  goneBody: 'Masa berlakunya sudah habis, atau pemiliknya sudah menariknya.',
  incompleteTitle: 'Tautan ini tidak lengkap',
  incompleteBody: 'Sebagian alamatnya hilang. Minta tautan lengkapnya lagi.',
  offlineTitle: 'Tidak ada koneksi',
  offlineBody: 'Periksa koneksi internet Anda lalu muat ulang halaman ini.',
  errorTitle: 'Terjadi kesalahan',
  errorBody: 'Tautan tidak dapat dimuat. Coba lagi sebentar lagi.',
  newerTitle: 'Halaman ini sudah usang',
  newerBody: 'Tautannya lebih baru daripada halaman ini. Muat ulang untuk melihat isinya.',
  preparingTitle: 'Hampir siap',
  preparingBody: 'Gambarnya masih dikirim. Muat ulang halaman ini sebentar lagi.',
  endsOn: (date) => `Tautan ini berakhir pada ${date}.`,
  sharedWith: 'Dibagikan dengan Pewit. Hanya orang yang memiliki tautan yang dapat membacanya.',
  report: 'Laporkan tautan ini',
  taskDone: 'Selesai: ',
  taskTodo: 'Belum: ',
  notShared: 'Tidak ikut dibagikan dengan tautan ini',
  table: 'Tabel',
  copy: 'Salin',
  copyCode: 'Salin kode',
  copied: 'Tersalin',
  copyFailed: 'Tidak dapat menyalin. Kodenya sudah dipilih: tekan Ctrl atau ⌘ + C.',
  onThisPage: 'Di halaman ini',
  bundle: 'Dokumen dalam tautan ini',
  updated: (date) => `Diperbarui ${date}`,
  readTime: (minutes) => `${minutes} menit baca`,
  progress: (done, total) => `${done} dari ${total} selesai`,
  callouts: {
    note: 'Catatan',
    tip: 'Tips',
    important: 'Penting',
    warning: 'Peringatan',
    caution: 'Awas',
  },
  tools: 'Pilihan halaman',
  export: 'Ekspor',
  exportPdf: 'PDF',
  exportPdfHint: 'Di jendela cetak, pilih “Simpan sebagai PDF”',
  exportMarkdown: 'Markdown (.md)',
  exportMarkdownHint: 'Teksnya, untuk diedit di aplikasi lain',
  exportNoPrint:
    'Browser ini tidak dapat membuat PDF. Buka tautannya di Safari, Chrome, atau browser lain, lalu coba lagi.',
  theme: 'Tema',
  themes: { system: 'Otomatis', light: 'Terang', dark: 'Gelap' },
  textSize: 'Ukuran teks',
  sizes: { small: 'Teks kecil', medium: 'Teks normal', large: 'Teks besar' },
  list: {
    groups: {
      overdue: 'Terlambat',
      today: 'Hari ini',
      tomorrow: 'Besok',
      none: 'Tanpa tanggal',
      done: 'Selesai',
    },
    starred: 'Berbintang',
    hideDone: 'Sembunyikan yang selesai',
    count: (total) => `${total} tugas`,
  },
};

/** The `lang` of the page: `id` for Indonesian, `en` for everything else, matching `stringsFor`. */
export function languageTag(language: string | undefined): 'id' | 'en' {
  return /^id(-|$)/i.test(language ?? '') ? 'id' : 'en';
}

/** Indonesian for `id` and `id-*`, English for everything else. */
export function stringsFor(language: string | undefined): Strings {
  return /^id(-|$)/i.test(language ?? '') ? id : en;
}
