// What the developer's page says beside the findings themselves (19G).

import type { AgentStrings } from './findings-text';
import type { Trouble } from './link';

export type Filter = 'all' | 'open' | 'fixed' | 'done';

export interface BoardStrings {
  tally: (ready: number, total: number) => string;
  filter: string;
  filters: Record<Filter, string>;
  nothing: string;
  mark: string;
  undo: string;
  /** Accessible names, which say which finding. */
  markOf: (title: string) => string;
  undoOf: (title: string) => string;
  sending: string;
  name: string;
  nameHint: string;
  nameMissing: string;
  save: string;
  cancel: string;
  markingAs: (name: string) => string;
  changeName: string;
  marked: (title: string) => string;
  unmarked: (title: string) => string;
  already: (name: string) => string;
  alreadyOpen: string;
  moved: string;
  overtaken: string;
  removed: string;
  troubles: Record<Trouble, string>;
  notLoaded: string;
  retry: string;
  agentCopy: string;
  agentCopied: (count: number) => string;
  agentFailed: string;
  preparingPdf: string;
  agent: AgentStrings;
}

const en: BoardStrings = {
  tally: (ready, total) => `${ready} of ${total} fixed or done`,
  filter: 'Show',
  filters: { all: 'All', open: 'Not done', fixed: 'Fixed', done: 'Done' },
  nothing: 'Nothing here.',
  mark: 'Mark as fixed',
  undo: 'Undo',
  markOf: (title) => `Mark as fixed: ${title}`,
  undoOf: (title) => `Undo, not fixed: ${title}`,
  sending: 'Saving…',
  name: 'Your name',
  nameHint: 'Everyone with this link sees it. It is kept in this browser.',
  nameMissing: 'Type a name first.',
  save: 'Save',
  cancel: 'Cancel',
  markingAs: (name) => `You mark as ${name}.`,
  changeName: 'Change name',
  marked: (title) => `Marked as fixed: ${title}`,
  unmarked: (title) => `Not fixed any more: ${title}`,
  already: (name) => (name ? `${name} already marked this.` : 'This was already marked.'),
  alreadyOpen: 'This was already taken back.',
  moved: 'This finding changed while the page was open. Read it again, then mark it.',
  overtaken: 'Somebody else answered at the same moment. This is what it says now.',
  removed: 'A finding you marked is no longer in this list.',
  troubles: {
    gone: 'This link is no longer active. This is what it said last.',
    offline: 'No connection, so this may not be saved. Try again.',
    refused: 'This link does not take answers any more.',
    conflict: 'Somebody else answered at the same moment. Try again.',
    busy: 'Too many requests from your network. Wait a minute and try again.',
    error: 'That did not work. Try again in a moment.',
  },
  notLoaded: 'The newest answers could not be loaded.',
  retry: 'Try again',
  agentCopy: 'Copy for an AI agent',
  agentCopied: (count) =>
    `Copied ${count === 1 ? '1 finding' : `${count} findings`} to fix. Pictures are not in the text.`,
  agentFailed: 'Could not copy. Export as Markdown instead.',
  preparingPdf: 'Getting the pictures ready…',
  agent: {
    intro: (title, count) =>
      `${count === 1 ? '1 finding' : `${count} findings`} from testing ${title}. Please discuss ${count === 1 ? 'it' : 'each one'} with me before you change any code.`,
    kinds: { issue: 'Issue', idea: 'Idea', question: 'Question' },
    urgent: 'urgent',
    expected: 'Expected',
    returned: 'Checked again, still wrong',
    app: 'Seen in',
    address: 'Address',
    page: 'Page title',
    system: 'System',
    pictures:
      'Some findings have a picture on the page they were shared on. Ask me for one if you need it.',
  },
};

const id: BoardStrings = {
  tally: (ready, total) => `${ready} dari ${total} diperbaiki atau selesai`,
  filter: 'Tampilkan',
  filters: { all: 'Semua', open: 'Belum selesai', fixed: 'Diperbaiki', done: 'Selesai' },
  nothing: 'Tidak ada apa-apa di sini.',
  mark: 'Tandai diperbaiki',
  undo: 'Urungkan',
  markOf: (title) => `Tandai diperbaiki: ${title}`,
  undoOf: (title) => `Urungkan, belum diperbaiki: ${title}`,
  sending: 'Menyimpan…',
  name: 'Nama Anda',
  nameHint: 'Semua orang yang punya tautan ini melihatnya. Nama disimpan di browser ini.',
  nameMissing: 'Isi nama dulu.',
  save: 'Simpan',
  cancel: 'Batal',
  markingAs: (name) => `Anda menandai sebagai ${name}.`,
  changeName: 'Ganti nama',
  marked: (title) => `Ditandai diperbaiki: ${title}`,
  unmarked: (title) => `Belum diperbaiki lagi: ${title}`,
  already: (name) => (name ? `${name} sudah menandai ini.` : 'Ini sudah ditandai.'),
  alreadyOpen: 'Tanda ini sudah ditarik.',
  moved: 'Temuan ini berubah saat halaman terbuka. Baca lagi, lalu tandai.',
  overtaken: 'Orang lain menjawab pada saat yang sama. Inilah isinya sekarang.',
  removed: 'Temuan yang Anda tandai sudah tidak ada di daftar ini.',
  troubles: {
    gone: 'Tautan ini tidak aktif lagi. Inilah isi terakhirnya.',
    offline: 'Tidak ada koneksi, jadi ini mungkin belum tersimpan. Coba lagi.',
    refused: 'Tautan ini tidak menerima jawaban lagi.',
    conflict: 'Orang lain menjawab pada saat yang sama. Coba lagi.',
    busy: 'Terlalu banyak permintaan dari jaringan Anda. Tunggu semenit lalu coba lagi.',
    error: 'Tidak berhasil. Coba lagi sebentar lagi.',
  },
  notLoaded: 'Jawaban terbaru tidak dapat dimuat.',
  retry: 'Coba lagi',
  agentCopy: 'Salin untuk agen AI',
  agentCopied: (count) =>
    `${count} temuan yang perlu diperbaiki tersalin. Gambar tidak ikut di teksnya.`,
  agentFailed: 'Tidak dapat menyalin. Ekspor sebagai Markdown saja.',
  preparingPdf: 'Menyiapkan gambar…',
  agent: {
    intro: (title, count) =>
      `${count} temuan dari pengujian ${title}. Tolong diskusikan ${count === 1 ? 'dulu' : 'satu per satu'} dengan saya sebelum mengubah kode.`,
    kinds: { issue: 'Masalah', idea: 'Ide', question: 'Pertanyaan' },
    urgent: 'mendesak',
    expected: 'Seharusnya',
    returned: 'Sudah dicek lagi, masih salah',
    app: 'Terlihat di',
    address: 'Alamat',
    page: 'Judul halaman',
    system: 'Sistem',
    pictures:
      'Beberapa temuan punya gambar di halaman tempat temuan ini dibagikan. Minta ke saya kalau perlu.',
  },
};

export const boardStrings = (language: string | undefined): BoardStrings =>
  /^id(-|$)/i.test(language ?? '') ? id : en;
