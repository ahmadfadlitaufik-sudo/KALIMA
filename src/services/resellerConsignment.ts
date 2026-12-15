import type { StockMovement } from '../types';

/** Hitungan untuk halaman Reseller & Konsinyasi. */

const DEFAULT_PARTNER_DISCOUNT = 20;

/** Harga titip = harga jual dikurangi diskon mitra (bawaan 20%). */
export const consignmentPrice = (retailPrice: number, diskonPersen: number | undefined): number =>
  Math.round(retailPrice * (1 - (diskonPersen ?? DEFAULT_PARTNER_DISCOUNT) / 100));

type PricedSku = { sku: string; price: number; hpp: number };

/** Jumlah pcs titipan, nilainya menurut HPP (sama dengan neraca) dan menurut harga titip (untuk plafon). Stok minus diabaikan. */
export const resellerStockSummary = (
  stockBySku: Record<string, number>,
  skus: PricedSku[],
  diskonPersen: number | undefined,
): { pcs: number; hppValue: number; consignmentValue: number } => {
  let pcs = 0;
  let hppValue = 0;
  let consignmentValue = 0;
  for (const [code, qty] of Object.entries(stockBySku)) {
    if (qty <= 0) {
      continue;
    }
    pcs += qty;
    const sku = skus.find((s) => s.sku === code);
    if (sku) {
      hppValue += qty * (sku.hpp || 0);
      consignmentValue += qty * consignmentPrice(sku.price, diskonPersen);
    }
  }
  return { pcs, hppValue, consignmentValue };
};

/** Sisa tagihan mitra: order atas nama mitra maupun customer CRM yang ditautkan ke mitra itu. */
export const resellerReceivable = (
  resellerId: string,
  orders: { customerId: string; sisaPiutang: number; statusOrder: string }[],
  customers: { id: string; resellerIdRef?: string }[],
): number => {
  const ids = new Set([resellerId, ...customers.filter((c) => c.resellerIdRef === resellerId).map((c) => c.id)]);
  return orders.filter((o) => ids.has(o.customerId) && o.statusOrder !== 'batal').reduce((sum, o) => sum + Math.max(0, o.sisaPiutang), 0);
};

/** "November 2026" untuk isian periode laporan laku. */
export const consignmentPeriodLabel = (date: Date): string => date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

/**
 * Gerakan stok untuk retur titipan. Barang baik: keluar dari lokasi mitra, masuk Gudang Utama.
 * Barang rusak: hanya keluar dari lokasi mitra sebagai reject; gudang tidak disentuh karena barangnya tidak pernah masuk gudang.
 */
export const returTitipMovements = (
  resellerNama: string,
  items: { sku: string; qty: number; kondisi: 'baik_ke_gudang' | 'rusak_ke_reject' }[],
  meta: { alasan: string; tanggal: string; recordedBy: string; idPrefix: string },
): StockMovement[] => {
  const lokasiMitra = `Reseller: ${resellerNama}`;
  const movements: StockMovement[] = [];
  items.forEach((it, i) => {
    if (it.kondisi === 'baik_ke_gudang') {
      movements.push(
        { id: `sm-retur-out-${meta.idPrefix}-${i}`, tanggal: meta.tanggal, sku: it.sku, tipe: 'retur_titip', qty: -it.qty, lokasi: lokasiMitra, referensi: `Retur Titipan: ${resellerNama}`, catatan: meta.alasan, recordedBy: meta.recordedBy },
        { id: `sm-retur-in-${meta.idPrefix}-${i}`, tanggal: meta.tanggal, sku: it.sku, tipe: 'retur_titip', qty: it.qty, lokasi: 'Gudang Utama', referensi: `Retur Masuk Gudang: ${resellerNama}`, catatan: `Barang baik kembali ke stok gudang: ${meta.alasan}`, recordedBy: meta.recordedBy },
      );
    } else {
      movements.push({ id: `sm-retur-rej-${meta.idPrefix}-${i}`, tanggal: meta.tanggal, sku: it.sku, tipe: 'reject', qty: -it.qty, lokasi: lokasiMitra, referensi: `Retur Cacat: ${resellerNama}`, catatan: `Barang cacat/rusak dari reseller: ${meta.alasan}`, recordedBy: meta.recordedBy });
    }
  });
  return movements;
};

/** Stok titipan dicatat per nama mitra; saat nama mitra diganti, lokasinya ikut dipindah agar titipan tidak hilang. */
export const renameResellerLocation = <M extends { lokasi: string }>(movements: M[], namaLama: string, namaBaru: string): M[] =>
  movements.map((m) => (m.lokasi === `Reseller: ${namaLama}` ? { ...m, lokasi: `Reseller: ${namaBaru}` } : m));

/** Bagi setoran mitra ke piutang order terlama lebih dulu; `sisa` = bagian setoran yang melebihi total piutang. */
export const allocateResellerPayment = (
  orders: { id: string; customerId: string; statusOrder: string; sisaPiutang: number; tanggal: string }[],
  payerIds: Set<string>,
  jumlah: number,
): { deductions: Map<string, number>; sisa: number } => {
  let sisa = jumlah;
  const deductions = new Map<string, number>();
  orders
    .filter((ord) => payerIds.has(ord.customerId) && ord.statusOrder !== 'batal' && ord.sisaPiutang > 0)
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    .forEach((ord) => {
      if (sisa <= 0) return;
      const potong = Math.min(sisa, ord.sisaPiutang);
      sisa -= potong;
      deductions.set(ord.id, potong);
    });
  return { deductions, sisa };
};
