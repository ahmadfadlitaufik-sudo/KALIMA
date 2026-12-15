import { describe, expect, it } from 'vitest';
import { buildOrderItems } from './orderItems';

const skus: Parameters<typeof buildOrderItems>[1] = [
  { sku: 'K-M', name: 'Kaos M', size: 'M', colorName: 'Hitam', price: 100000, hpp: 40000 },
  { sku: 'K-L', name: 'Kaos L', size: 'L', colorName: 'Hitam', price: 110000, hpp: 0 },
];

describe('buildOrderItems', () => {
  it('prices items from the master unless a unit price is given', () => {
    const result = buildOrderItems([{ sku: 'K-M', qty: 2 }, { sku: 'K-L', qty: 1, hargaSatuan: 90000 }], skus);
    expect(result.ok && result.items.map((i) => [i.hargaSatuan, i.hppSatuan, i.subtotal])).toEqual([[100000, 40000, 200000], [90000, 0, 90000]]);
    expect(result.ok && [result.subtotal, result.totalHpp]).toEqual([290000, 80000]);
  });

  it('refuses a SKU that is not in the master instead of inventing a price and cost', () => {
    expect(buildOrderItems([{ sku: 'X-1', qty: 1 }], skus)).toEqual({ ok: false, error: 'SKU X-1 tidak terdaftar di master produk.' });
  });

  it('refuses a quantity that is not a positive whole number', () => {
    expect(buildOrderItems([{ sku: 'K-M', qty: 0 }], skus).ok).toBe(false);
    expect(buildOrderItems([{ sku: 'K-M', qty: 1.5 }], skus).ok).toBe(false);
  });

  it('keeps the cost an item already had when an order is edited', () => {
    const result = buildOrderItems([{ sku: 'K-M', qty: 3 }], skus, [{ sku: 'K-M', hppSatuan: 35000 }]);
    expect(result.ok && result.items[0].hppSatuan).toBe(35000);
  });
});
