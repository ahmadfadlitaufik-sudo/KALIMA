import { describe, expect, it } from 'vitest';
import { allocateResellerPayment, consignmentPrice, consignmentPeriodLabel, resellerReceivable, renameResellerLocation, resellerStockSummary, returTitipMovements } from './resellerConsignment';

describe('consignmentPrice', () => {
  it('applies the partner discount to the retail price', () => {
    expect(consignmentPrice(150_000, 25)).toBe(112_500);
    expect(consignmentPrice(150_000, 20)).toBe(120_000);
  });

  it('falls back to 20% when the partner has no discount set', () => {
    expect(consignmentPrice(100_000, undefined)).toBe(80_000);
  });
});

describe('resellerStockSummary', () => {
  const skus = [
    { sku: 'A', price: 150_000, hpp: 60_000 },
    { sku: 'B', price: 100_000, hpp: 40_000 },
  ];

  it('values stock at HPP and at the partner price, ignoring minus stock', () => {
    expect(resellerStockSummary({ A: 2, B: -3, C: 1 }, skus, 20)).toEqual({ pcs: 3, hppValue: 120_000, consignmentValue: 240_000 });
  });
});

describe('resellerReceivable', () => {
  const order = (customerId: string, sisaPiutang: number, statusOrder = 'selesai') => ({ customerId, sisaPiutang, statusOrder });

  it('counts unpaid orders of the partner and of customers linked to it, skipping cancelled ones', () => {
    const orders = [order('res-1', 100), order('cust-9', 50), order('cust-9', 70, 'batal'), order('cust-2', 30)];
    const customers = [
      { id: 'cust-9', resellerIdRef: 'res-1' },
      { id: 'cust-2', resellerIdRef: undefined },
    ];
    expect(resellerReceivable('res-1', orders, customers)).toBe(150);
  });
});

describe('consignmentPeriodLabel', () => {
  it('names the month in Indonesian', () => {
    expect(consignmentPeriodLabel(new Date(2026, 10, 18))).toBe('November 2026');
  });
});

describe('returTitipMovements', () => {
  const movements = returTitipMovements(
    'Toko A',
    [
      { sku: 'K1', qty: 3, kondisi: 'baik_ke_gudang' },
      { sku: 'K2', qty: 2, kondisi: 'rusak_ke_reject' },
    ],
    { alasan: 'retur', tanggal: '2026-12-15', recordedBy: 'Owner', idPrefix: 'x' },
  );
  const stockAt = (sku: string, lokasi: string) => movements.filter((m) => m.sku === sku && m.lokasi === lokasi).reduce((sum, m) => sum + m.qty, 0);

  it('moves good items from the partner back to the warehouse', () => {
    expect(stockAt('K1', 'Reseller: Toko A')).toBe(-3);
    expect(stockAt('K1', 'Gudang Utama')).toBe(3);
  });

  it('takes damaged items off the partner as reject without touching warehouse stock', () => {
    expect(stockAt('K2', 'Reseller: Toko A')).toBe(-2);
    expect(stockAt('K2', 'Gudang Utama')).toBe(0);
    expect(movements.filter((m) => m.sku === 'K2').map((m) => m.tipe)).toEqual(['reject']);
  });
});

describe('renameResellerLocation', () => {
  it('moves consignment stock to the new partner name and leaves other locations alone', () => {
    const movements = [
      { id: 'a', lokasi: 'Reseller: Toko A', qty: 5 },
      { id: 'b', lokasi: 'Gudang Utama', qty: -5 },
      { id: 'c', lokasi: 'Reseller: Toko AB', qty: 2 },
    ];
    expect(renameResellerLocation(movements, 'Toko A', 'Toko Baru').map((m) => m.lokasi)).toEqual(['Reseller: Toko Baru', 'Gudang Utama', 'Reseller: Toko AB']);
  });
});

describe('allocateResellerPayment', () => {
  const orders = [
    { id: 'b', customerId: 'r1', statusOrder: 'selesai', sisaPiutang: 300, tanggal: '2026-12-02' },
    { id: 'a', customerId: 'r1', statusOrder: 'selesai', sisaPiutang: 200, tanggal: '2026-12-01' },
    { id: 'x', customerId: 'r1', statusOrder: 'batal', sisaPiutang: 999, tanggal: '2026-11-01' },
    { id: 'y', customerId: 'other', statusOrder: 'selesai', sisaPiutang: 999, tanggal: '2026-11-01' },
  ];

  it('pays the oldest open receivables of the partner first', () => {
    const result = allocateResellerPayment(orders, new Set(['r1']), 350);
    expect([...result.deductions]).toEqual([['a', 200], ['b', 150]]);
    expect(result.sisa).toBe(0);
  });

  it('reports the part of a deposit that is larger than what the partner owes', () => {
    expect(allocateResellerPayment(orders, new Set(['r1']), 600).sisa).toBe(100);
  });
});
