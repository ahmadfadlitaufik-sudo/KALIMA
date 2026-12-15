/** Pemeriksaan sebelum data impor menimpa data aplikasi. */
import type { OrderItem, SKUItem } from '../types';
import { buildOrderItems } from './orderItems';

const BACKUP_COLLECTIONS: [key: string, label: string][] = [
  ['skus', 'SKU'],
  ['series', 'Lini'],
  ['orders', 'Order'],
  ['stockMovements', 'Mutasi stok'],
  ['stockOpnameSessions', 'Sesi opname'],
  ['customers', 'Pelanggan'],
  ['resellers', 'Reseller'],
  ['suratTitip', 'Surat titip'],
  ['vendors', 'Vendor'],
  ['purchaseOrders', 'PO'],
  ['cashAccounts', 'Akun kas'],
  ['cashMutations', 'Mutasi kas'],
  ['biayaOperasional', 'Biaya operasional'],
  ['bankReconciliations', 'Rekonsiliasi bank'],
];

/** Daftar isi backup JSON; kosong bila teks itu bukan backup Kalima. */
export const backupSummary = (parsed: unknown): { label: string; count: number }[] => {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return [];
  }
  const data = parsed as Record<string, unknown>;
  return BACKUP_COLLECTIONS.filter(([key]) => Array.isArray(data[key])).map(([key, label]) => ({ label, count: (data[key] as unknown[]).length }));
};

/** "Rp 129.000" → 129000; null bila kosong atau tidak berisi angka. */
export const parseAmount = (raw: unknown): number | null => {
  const digits = String(raw ?? '').replace(/[^0-9-]/g, '');
  if (digits === '' || digits === '-') {
    return null;
  }
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
};

/** Alasan baris SKU ditolak, atau null bila lengkap. */
export const skuRowProblem = (row: { sku: string; name: string; price: number | null; hpp: number | null }): string | null => {
  const missing = [
    !row.sku.trim() && 'kode SKU',
    !row.name.trim() && 'nama',
    !(row.price && row.price > 0) && 'harga jual',
    !(row.hpp && row.hpp > 0) && 'HPP',
  ].filter(Boolean);
  return missing.length ? `${missing.join(', ')} kosong` : null;
};

type ImportOrderRow = { sku: string; qty: string; harga: string; hpp: string };

/**
 * Rencana impor order dari CSV: order yang nomornya sudah ada, SKU yang tidak terdaftar/kosong, atau qty tidak valid
 * dilewati (dengan alasan). Harga & HPP dari kolom bila diisi, selain itu dari master; tidak ada angka karangan.
 */
export const planOrderImport = (
  groups: { noOrder: string; rows: ImportOrderRow[] }[],
  skus: (Pick<SKUItem, 'sku' | 'name' | 'size' | 'colorName' | 'price'> & { hpp?: number })[],
  existingNoOrders: Set<string>,
): { orders: { noOrder: string; items: OrderItem[]; subtotal: number; totalHpp: number }[]; skipped: string[] } => {
  const orders: { noOrder: string; items: OrderItem[]; subtotal: number; totalHpp: number }[] = [];
  const skipped: string[] = [];
  for (const group of groups) {
    if (existingNoOrders.has(group.noOrder)) {
      skipped.push(`${group.noOrder}: nomor order sudah ada`);
      continue;
    }
    const lines = group.rows.map((row) => {
      const code = row.sku.trim();
      const master = skus.find((s) => s.sku.toLowerCase() === code.toLowerCase());
      return { sku: master?.sku ?? code, qty: Number(row.qty), harga: parseAmount(row.harga), hpp: parseAmount(row.hpp) };
    });
    const empty = lines.find((line) => !line.sku);
    if (empty) {
      skipped.push(`${group.noOrder}: kolom SKU kosong`);
      continue;
    }
    const built = buildOrderItems(
      lines.map((line) => ({ sku: line.sku, qty: line.qty, ...(line.harga !== null ? { hargaSatuan: line.harga } : {}) })),
      skus,
    );
    if (!built.ok) {
      skipped.push(`${group.noOrder}: ${built.error}`);
      continue;
    }
    let totalHpp = 0;
    const items = built.items.map((item, index) => {
      const hppSatuan = lines[index].hpp ?? item.hppSatuan;
      totalHpp += hppSatuan * item.qty;
      return { ...item, hppSatuan };
    });
    orders.push({ noOrder: group.noOrder, items, subtotal: built.subtotal, totalHpp });
  }
  return { orders, skipped };
};

/** Saldo awal untuk SKU di lokasi ini sudah pernah diimpor. */
export const openingStockAlreadyImported = (
  movements: { sku: string; lokasi: string; referensi?: string }[],
  sku: string,
  lokasi: string,
): boolean => movements.some((m) => m.referensi === 'MIGRASI-EXCEL-AWAL' && m.sku === sku && m.lokasi === lokasi);

/**
 * Gabungkan biaya impor. Mode tambah: baris yang tanggal, jumlah, dan keterangannya sudah tercatat dilewati.
 * Mode timpa: hanya biaya lama pada bulan-bulan yang ada di file yang diganti.
 */
export const mergeImportedExpenses = <T extends { tanggal: string; jumlah: number; deskripsi: string }>(
  existing: T[],
  incoming: T[],
  replace: boolean,
): { list: T[]; skipped: number } => {
  if (replace) {
    const months = new Set(incoming.map((e) => e.tanggal.slice(0, 7)));
    return { list: [...incoming, ...existing.filter((e) => !months.has(e.tanggal.slice(0, 7)))], skipped: 0 };
  }
  const key = (e: T) => `${e.tanggal}|${e.jumlah}|${e.deskripsi.trim().toLowerCase()}`;
  const known = new Set(existing.map(key));
  const fresh = incoming.filter((e) => !known.has(key(e)));
  return { list: [...fresh, ...existing], skipped: incoming.length - fresh.length };
};
