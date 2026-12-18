// The viewer is a public page, so it speaks English and Indonesian like the app (AGENTS.md, rule 6). The
// language comes from the browser; there is no setting and nothing is stored.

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
  endsOn: (date: string) => string;
  sharedWith: string;
  report: string;
  taskDone: string;
  taskTodo: string;
  notShared: string;
  table: string;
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
  endsOn: (date) => `This link ends on ${date}.`,
  sharedWith: 'Shared with Pewit. Only people with the link can read this.',
  report: 'Report this link',
  taskDone: 'Done: ',
  taskTodo: 'To do: ',
  notShared: 'Not shared with this link',
  table: 'Table',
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
  endsOn: (date) => `Tautan ini berakhir pada ${date}.`,
  sharedWith: 'Dibagikan dengan Pewit. Hanya orang yang memiliki tautan yang dapat membacanya.',
  report: 'Laporkan tautan ini',
  taskDone: 'Selesai: ',
  taskTodo: 'Belum: ',
  notShared: 'Tidak ikut dibagikan dengan tautan ini',
  table: 'Tabel',
};

/** Indonesian for `id` and `id-*`, English for everything else. */
export function stringsFor(language: string | undefined): Strings {
  return /^id(-|$)/i.test(language ?? '') ? id : en;
}
