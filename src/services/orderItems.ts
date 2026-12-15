import type { OrderItem, SKUItem } from '../types';

type MasterSku = Pick<SKUItem, 'sku' | 'name' | 'size' | 'colorName' | 'price'> & { hpp?: number };

/**
 * Susun item order dari master SKU. SKU yang tidak terdaftar dan qty yang bukan bilangan bulat positif ditolak,
 * jadi tidak ada harga/HPP karangan. Saat order diedit, HPP item yang sudah ada dipertahankan.
 */
export const buildOrderItems = (
  items: { sku: string; qty: number; hargaSatuan?: number }[],
  skus: MasterSku[],
  previous: { sku: string; hppSatuan: number }[] = [],
): { ok: true; items: OrderItem[]; subtotal: number; totalHpp: number } | { ok: false; error: string } => {
  const result: OrderItem[] = [];
  let subtotal = 0;
  let totalHpp = 0;
  for (const it of items) {
    const skuObj = skus.find((s) => s.sku === it.sku);
    if (!skuObj) return { ok: false, error: `SKU ${it.sku} tidak terdaftar di master produk.` };
    if (!Number.isInteger(it.qty) || it.qty <= 0) return { ok: false, error: `Jumlah ${it.sku} harus bilangan bulat lebih dari 0.` };
    const hargaSatuan = it.hargaSatuan !== undefined ? it.hargaSatuan : skuObj.price;
    const hppSatuan = previous.find((p) => p.sku === it.sku)?.hppSatuan ?? skuObj.hpp ?? 0;
    const itemSubtotal = hargaSatuan * it.qty;
    subtotal += itemSubtotal;
    totalHpp += hppSatuan * it.qty;
    result.push({
      sku: it.sku,
      namaProduk: skuObj.name || it.sku,
      size: skuObj.size,
      colorName: skuObj.colorName || '',
      qty: it.qty,
      hargaSatuan,
      hppSatuan,
      subtotal: itemSubtotal,
    });
  }
  return { ok: true, items: result, subtotal, totalHpp };
};
