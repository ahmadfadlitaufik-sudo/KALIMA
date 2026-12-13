import { describe, expect, it } from 'vitest';
import { repairMissingHpp } from './hppRepair';
import type { BOMItem, Order, ProductSeries, SKUItem } from '../types';

const series = [{ code: '210OV', baseCost: 50000 }] as ProductSeries[];
const bomItems = [{ biayaPerUnit: 2000 }, { biayaPerUnit: 500 }] as BOMItem[];
const skus = [
  { sku: 'KLM-210-HT-L', seriesCode: '210OV', hpp: 57500 },
  { sku: 'KLM-210-PT-L', seriesCode: '210OV', hpp: 0 },
  { sku: 'KIDS-01', seriesCode: 'KIDS', hpp: 0 },
] as SKUItem[];

const order = (items: { sku: string; qty: number; hppSatuan: number }[]): Order =>
  ({
    id: 'o1',
    subtotal: 200000,
    diskon: 0,
    adminFeeAmount: 10000,
    totalHpp: items.reduce((sum, it) => sum + it.qty * it.hppSatuan, 0),
    labaKotor: 190000 - items.reduce((sum, it) => sum + it.qty * it.hppSatuan, 0),
    items,
  }) as unknown as Order;

describe('repairMissingHpp', () => {
  it('fills a missing HPP from the master SKU and marks it as an estimate', () => {
    const result = repairMissingHpp([order([{ sku: 'KLM-210-HT-L', qty: 2, hppSatuan: 0 }])], skus, series, bomItems);

    expect(result.orders[0].items[0]).toMatchObject({ hppSatuan: 57500, hppEstimasi: true });
    expect(result.orders[0].totalHpp).toBe(115000);
    expect(result.orders[0].labaKotor).toBe(75000);
    expect(result.orders[0].adminFeeAmount).toBe(10000);
    expect(result).toMatchObject({ repairedItems: 1, repairedOrders: 1, unresolvedItems: 0 });
  });

  it('falls back to series base cost plus accessories when the SKU has no HPP', () => {
    const result = repairMissingHpp([order([{ sku: 'KLM-210-PT-L', qty: 1, hppSatuan: 0 }])], skus, series, bomItems);

    expect(result.orders[0].items[0].hppSatuan).toBe(52500);
  });

  it('fixes an apparel HPP that was saved without its thousands (decimal import error)', () => {
    const result = repairMissingHpp([order([{ sku: 'KLM-210-HT-L', qty: 1, hppSatuan: 57.5 }])], skus, series, bomItems);

    expect(result.orders[0].items[0].hppSatuan).toBe(57500);
  });

  it('keeps a low but plausible HPP that someone entered on purpose', () => {
    const orders = [order([{ sku: 'KLM-210-HT-L', qty: 1, hppSatuan: 15000 }])];

    const result = repairMissingHpp(orders, skus, series, bomItems);

    expect(result.orders).toBe(orders);
    expect(result.repairedItems).toBe(0);
  });

  it('leaves an item alone and counts it when no estimate source exists', () => {
    const orders = [order([{ sku: 'KIDS-01', qty: 1, hppSatuan: 0 }])];

    const result = repairMissingHpp(orders, skus, series, bomItems);

    expect(result.orders).toBe(orders);
    expect(result.unresolvedItems).toBe(1);
  });

  it('changes nothing on a second run', () => {
    const first = repairMissingHpp([order([{ sku: 'KLM-210-HT-L', qty: 2, hppSatuan: 0 }])], skus, series, bomItems);

    const second = repairMissingHpp(first.orders, skus, series, bomItems);

    expect(second.orders).toBe(first.orders);
    expect(second.repairedItems).toBe(0);
  });
});
