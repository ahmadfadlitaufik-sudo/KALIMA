/**
 * Tanggal kalender lokal (YYYY-MM-DD). Jangan pakai toISOString() untuk "hari ini":
 * itu tanggal UTC, jadi transaksi pukul 00.00–08.00 WITA tercatat di tanggal kemarin.
 */
export const toLocalDateString = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
