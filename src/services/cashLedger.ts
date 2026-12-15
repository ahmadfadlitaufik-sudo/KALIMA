import { CashAccount, CashMutation, CashPos } from '../types';

/** Satu gerakan kas masuk/keluar yang akan dibukukan ke satu akun. */
export interface CashEntry {
  accountId: string;
  tipe: 'masuk' | 'keluar';
  jumlah: number;
  kategori: string;
  deskripsi: string;
  referensi?: string;
  tanggal: string;
  waktu: string;
  dicatatOleh: string;
  pos?: CashPos;
}

let sequence = 0;
const newMutationId = (): string => `mut-${Date.now()}-${(sequence++).toString(36)}-${Math.random().toString(36).substring(2, 6)}`;

/**
 * Bukukan gerakan kas berurutan: tiap gerakan memakai saldo hasil gerakan sebelumnya,
 * jadi beberapa gerakan pada akun yang sama tidak saling menimpa.
 * Gerakan ke akun yang tidak ada atau bernominal ≤ 0 dilewati.
 */
export const applyCashEntries = <A extends Pick<CashAccount, 'id' | 'nama' | 'saldo'>>(accounts: A[], entries: CashEntry[]): { accounts: A[]; mutations: CashMutation[] } => {
  let current = accounts;
  const mutations: CashMutation[] = [];
  for (const entry of entries) {
    const target = current.find((a) => a.id === entry.accountId);
    if (!target || !(entry.jumlah > 0)) {
      continue;
    }
    const saldoSetelah = target.saldo + (entry.tipe === 'masuk' ? entry.jumlah : -entry.jumlah);
    current = current.map((a) => (a.id === target.id ? { ...a, saldo: saldoSetelah } : a));
    mutations.push({
      id: newMutationId(),
      tanggal: entry.tanggal,
      waktu: entry.waktu,
      accountId: target.id,
      accountNama: target.nama,
      tipe: entry.tipe,
      jumlah: entry.jumlah,
      kategori: entry.kategori,
      deskripsi: entry.deskripsi,
      referensi: entry.referensi,
      saldoSetelah,
      dicatatOleh: entry.dicatatOleh,
      ...(entry.pos ? { pos: entry.pos } : {}),
    });
  }
  return { accounts: current, mutations };
};

type OpexCash = { accountId?: string; jumlah: number };

/** Gerakan kas koreksi saat biaya OPEX diedit (nominal dan/atau akun berubah). */
export const opexEditEntries = (before: OpexCash, after: OpexCash): { accountId: string; tipe: 'masuk' | 'keluar'; jumlah: number }[] => {
  if (before.accountId && before.accountId === after.accountId) {
    const diff = after.jumlah - before.jumlah;
    if (diff === 0) return [];
    return [{ accountId: before.accountId, tipe: diff > 0 ? 'keluar' : 'masuk', jumlah: Math.abs(diff) }];
  }
  const result: { accountId: string; tipe: 'masuk' | 'keluar'; jumlah: number }[] = [];
  if (before.accountId && before.jumlah > 0) result.push({ accountId: before.accountId, tipe: 'masuk', jumlah: before.jumlah });
  if (after.accountId && after.jumlah > 0) result.push({ accountId: after.accountId, tipe: 'keluar', jumlah: after.jumlah });
  return result;
};

/** Pilihan kas manual. "beban" dicatat sebagai biaya OPEX; sisanya ditandai di mutasi untuk laba rugi & neraca. */
export const MANUAL_CASH_CATEGORIES: { masuk: { value: string; pos: CashPos }[]; keluar: { value: string; pos: CashPos | 'beban' }[] } = {
  masuk: [
    { value: 'Pendapatan Lain-lain', pos: 'pendapatan_lain' },
    { value: 'Pengembalian Dana', pos: 'pendapatan_lain' },
    { value: 'Setoran Modal / Investor', pos: 'modal' },
  ],
  keluar: [
    { value: 'Operasional Harian', pos: 'beban' },
    { value: 'Transport / BBM / Parkir', pos: 'beban' },
    { value: 'Konsumsi & Pantry Tim', pos: 'beban' },
    { value: 'Biaya Admin Bank / Pajak', pos: 'beban' },
    { value: 'Perlengkapan Toko', pos: 'beban' },
    { value: 'Pengeluaran Lain-lain', pos: 'beban' },
    { value: 'Prive / Ambil Pribadi Owner', pos: 'prive' },
  ],
};

export const manualCashCategory = (value: string): { value: string; pos: CashPos | 'beban' } | undefined =>
  [...MANUAL_CASH_CATEGORIES.masuk, ...MANUAL_CASH_CATEGORIES.keluar].find((c) => c.value === value);

/** Jumlah mutasi bertanda `pos` dalam rentang tanggal (inklusif; batas kosong = tanpa batas). */
export const cashPosTotal = (
  mutations: { pos?: string; tanggal: string; jumlah: number }[],
  pos: CashPos,
  range: { start?: string; end?: string },
): number =>
  mutations.reduce((sum, m) => {
    if (m.pos !== pos) return sum;
    if (range.start && m.tanggal < range.start) return sum;
    if (range.end && m.tanggal > range.end) return sum;
    return sum + m.jumlah;
  }, 0);

/**
 * Laba bersih untuk neraca: penjualan bersih − HPP − fee admin − OPEX + pendapatan lain,
 * dihitung sejak tanggal saldo awal (kalau diisi). Order batal tidak dihitung.
 */
export const currentPeriodProfit = (
  orders: { tanggal: string; statusOrder: string; totalTagihan: number; ongkir?: number; totalHpp?: number; adminFeeAmount?: number }[],
  opex: { tanggal: string; jumlah: number }[],
  mutations: { pos?: string; tanggal: string; jumlah: number }[],
  since?: string,
): number => {
  const inPeriod = (tanggal: string) => !since || tanggal >= since;
  let profit = 0;
  for (const o of orders) {
    if (o.statusOrder === 'batal' || !inPeriod(o.tanggal)) continue;
    profit += o.totalTagihan - (o.ongkir || 0) - (o.totalHpp || 0) - (o.adminFeeAmount || 0);
  }
  for (const b of opex) {
    if (inPeriod(b.tanggal)) profit -= b.jumlah || 0;
  }
  return profit + cashPosTotal(mutations, 'pendapatan_lain', { start: since });
};
