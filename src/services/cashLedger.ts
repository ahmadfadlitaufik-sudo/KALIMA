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
  orders: {
    tanggal: string;
    statusOrder: string;
    totalTagihan: number;
    ongkir?: number;
    totalHpp?: number;
    adminFeeAmount?: number;
    danaDitahan?: number;
    biayaHangus?: number;
    tanggalBatal?: string;
  }[],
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
  return profit + cashPosTotal(mutations, 'pendapatan_lain', { start: since }) + retainedCancelledIncome(orders, { start: since });
};

/** Hasil bersih order batal: dana yang ditahan dikurangi ongkir/admin yang sudah keluar dari kas dan tidak kembali. */
export const cancelledOrderNet = (o: { danaDitahan?: number; biayaHangus?: number }): number => (o.danaDitahan || 0) - (o.biayaHangus || 0);

/**
 * Pendapatan (atau beban, bila negatif) lain dari order batal menurut tanggal batal, dalam rentang inklusif:
 * dana yang tidak dikembalikan ke pembeli dikurangi ongkir/admin yang hangus.
 */
export const retainedCancelledIncome = (
  orders: { statusOrder: string; tanggal: string; tanggalBatal?: string; danaDitahan?: number; biayaHangus?: number }[],
  range: { start?: string; end?: string },
): number =>
  orders.reduce((sum, o) => {
    if (o.statusOrder !== 'batal') return sum;
    const date = o.tanggalBatal || o.tanggal;
    if (range.start && date < range.start) return sum;
    if (range.end && date > range.end) return sum;
    return sum + cancelledOrderNet(o);
  }, 0);

/** Kategori mutasi saat ongkir talangan dan fee marketplace dipotong dari kas ketika order dibuat. */
const ORDER_FEE_CATEGORIES = { ongkir: 'Biaya Pengiriman (Ongkir)', admin: 'Biaya Admin Marketplace' } as const;

/**
 * Ongkir dan fee admin yang pernah dipotong dari kas untuk order ini, bersih per akun,
 * sebagai gerakan kas masuk untuk mengembalikannya saat order dibatalkan.
 */
export const cancelledOrderFeeRefunds = (
  mutations: { accountId: string; tipe: string; jumlah: number; kategori: string; referensi?: string }[],
  noOrder: string,
): { ongkir: { accountId: string; tipe: 'masuk'; jumlah: number }[]; admin: { accountId: string; tipe: 'masuk'; jumlah: number }[] } => {
  const perAccount = (kategori: string) => {
    const net = new Map<string, number>();
    for (const m of mutations) {
      if (m.referensi !== `Order #${noOrder}` || m.kategori !== kategori) continue;
      const sign = m.tipe === 'masuk' ? -1 : 1;
      net.set(m.accountId, (net.get(m.accountId) ?? 0) + sign * m.jumlah);
    }
    return [...net].filter(([, jumlah]) => jumlah > 0).map(([accountId, jumlah]) => ({ accountId, tipe: 'masuk' as const, jumlah }));
  };
  return { ongkir: perAccount(ORDER_FEE_CATEGORIES.ongkir), admin: perAccount(ORDER_FEE_CATEGORIES.admin) };
};

/**
 * Gerakan kas pembalik untuk data yang dihapus: total uang yang pernah digerakkan oleh mutasi
 * berreferensi `referensi`, dihitung bersih per akun, lalu dibalik. Akun yang bersihnya nol dilewati.
 */
export const reversalEntries = (
  mutations: { accountId: string; tipe: string; jumlah: number; referensi?: string }[],
  referensi: string[],
): { accountId: string; tipe: 'masuk' | 'keluar'; jumlah: number }[] => {
  const refs = new Set(referensi);
  const net = new Map<string, number>();
  for (const m of mutations) {
    if (!m.referensi || !refs.has(m.referensi)) continue;
    net.set(m.accountId, (net.get(m.accountId) ?? 0) + (m.tipe === 'masuk' ? m.jumlah : -m.jumlah));
  }
  return [...net.entries()].filter(([, value]) => value !== 0).map(([accountId, value]) => ({ accountId, tipe: value > 0 ? 'keluar' : 'masuk', jumlah: Math.abs(value) }));
};

/** Nomor jurnal berikutnya untuk bulan `tanggal`: lanjut dari nomor terbesar bulan itu, jadi tidak dobel setelah ada yang dihapus. */
export const nextJournalNo = (entries: { noJurnal: string }[], tanggal: string): string => {
  const prefix = `JU-${tanggal.replace(/-/g, '').substring(0, 6)}-`;
  const highest = entries.reduce((max, e) => (e.noJurnal.startsWith(prefix) ? Math.max(max, Number(e.noJurnal.slice(prefix.length)) || 0) : max), 0);
  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
};

/**
 * Posisi PO di neraca. Hutang ke vendor baru ada untuk barang yang sudah diterima
 * (sebanding qty diterima; status "diterima" = penuh). Bayaran yang melebihi nilai barang diterima = uang muka.
 */
export const purchaseOrderPosition = (
  purchaseOrders: { statusPO: string; totalTagihan: number; jumlahTerbayar: number; totalQtyPesan: number; totalQtyDiterima: number }[],
): { hutangVendor: number; uangMukaVendor: number } => {
  let hutangVendor = 0;
  let uangMukaVendor = 0;
  for (const po of purchaseOrders) {
    if (po.statusPO === 'batal') continue;
    const receivedShare = po.statusPO === 'diterima' ? 1 : po.totalQtyPesan > 0 ? Math.min(1, Math.max(0, (po.totalQtyDiterima || 0) / po.totalQtyPesan)) : 0;
    const nilaiDiterima = Math.round(po.totalTagihan * receivedShare);
    const terbayar = po.jumlahTerbayar || 0;
    hutangVendor += Math.max(0, nilaiDiterima - terbayar);
    uangMukaVendor += Math.max(0, terbayar - nilaiDiterima);
  }
  return { hutangVendor, uangMukaVendor };
};

/**
 * Akun penerima pembayaran: akun yang dipilih; kalau tidak ada, akun yang cocok dengan metode bayar;
 * kalau tetap tidak ketemu, akun utama — supaya uang yang diterima selalu tercatat di buku kas.
 */
export const pickPaymentAccount = <A extends { id: string; nama: string; tipe: string; isDefault?: boolean }>(
  accounts: A[],
  accountId: string | undefined,
  method: string,
): A | undefined => {
  const chosen = accountId ? accounts.find((a) => a.id === accountId) : undefined;
  if (chosen) return chosen;
  const lower = (method || '').toLowerCase();
  const byName = (word: string) => accounts.find((a) => a.nama.toLowerCase().includes(word));
  const matched = lower.includes('bca')
    ? byName('bca')
    : lower.includes('mandiri')
      ? byName('mandiri')
      : lower.includes('bsi')
        ? byName('bsi')
        : lower.includes('cash') || lower.includes('tunai') || lower.includes('cod')
          ? accounts.find((a) => a.tipe === 'tunai')
          : lower.includes('qris')
            ? accounts.find((a) => a.tipe === 'e-wallet')
            : undefined;
  return matched ?? accounts.find((a) => a.isDefault) ?? accounts[0];
};

/** Perubahan "sudah dibayar" saat order diedit, sebagai satu gerakan kas untuk selisihnya; null bila tidak berubah. */
export const paymentCorrection = (lama: number, baru: number): { tipe: 'masuk' | 'keluar'; jumlah: number } | null => {
  const selisih = (baru || 0) - (lama || 0);
  if (selisih === 0) return null;
  return { tipe: selisih > 0 ? 'masuk' : 'keluar', jumlah: Math.abs(selisih) };
};
