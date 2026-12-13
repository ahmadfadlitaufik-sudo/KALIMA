import type { BOMItem, Order, ProductSeries, SKUItem } from '../types';

/** Seri kaos dewasa: HPP di bawah Rp 1.000 pasti salah ketik desimal (mis. 57,5 untuk 57.500). */
const APPAREL_SERIES = ['210OV', '290OV', '185RG'];
const IMPLAUSIBLE_APPAREL_HPP = 1000;

export interface HppRepairResult {
  orders: Order[];
  repairedItems: number;
  repairedOrders: number;
  /** Item tanpa HPP yang tidak bisa diperkirakan (SKU/seri tidak dikenal atau HPP master kosong). */
  unresolvedItems: number;
}

/**
 * Isi HPP item order yang kosong (atau jelas salah desimal) dengan perkiraan dari Master SKU,
 * atau biaya dasar seri + aksesoris. Item yang diisi ditandai `hppEstimasi`.
 * Laba kotor disesuaikan sebesar selisih HPP; biaya admin tidak diubah.
 * Mengembalikan array `orders` yang sama bila tidak ada yang berubah.
 */
export const repairMissingHpp = (orders: Order[], skus: SKUItem[], series: ProductSeries[], bomItems: BOMItem[]): HppRepairResult => {
  const accessories = bomItems.reduce((sum, item) => sum + (item.biayaPerUnit || 0), 0);
  let repairedItems = 0;
  let repairedOrders = 0;
  let unresolvedItems = 0;

  const estimateFor = (sku: SKUItem | undefined): number | null => {
    if (sku && sku.hpp > 0) {
      return sku.hpp;
    }
    const seriesItem = sku ? series.find((s) => s.code === sku.seriesCode) : undefined;
    return seriesItem && seriesItem.baseCost > 0 ? seriesItem.baseCost + accessories : null;
  };

  const repaired = orders.map((order) => {
    let hppDelta = 0;
    const items = order.items.map((item) => {
      const sku = skus.find((s) => s.sku === item.sku);
      const isApparel = !!sku && APPAREL_SERIES.includes(sku.seriesCode);
      const needsRepair = !(item.hppSatuan > 0) || (isApparel && item.hppSatuan < IMPLAUSIBLE_APPAREL_HPP);
      if (!needsRepair) {
        return item;
      }
      const estimate = estimateFor(sku);
      if (estimate === null) {
        unresolvedItems += 1;
        return item;
      }
      repairedItems += 1;
      hppDelta += (estimate - (item.hppSatuan || 0)) * item.qty;
      return { ...item, hppSatuan: estimate, hppEstimasi: true };
    });
    if (items.every((item, index) => item === order.items[index])) {
      return order;
    }
    repairedOrders += 1;
    return {
      ...order,
      items,
      totalHpp: (order.totalHpp || 0) + hppDelta,
      labaKotor: (order.labaKotor || 0) - hppDelta,
    };
  });

  return { orders: repairedOrders > 0 ? repaired : orders, repairedItems, repairedOrders, unresolvedItems };
};
