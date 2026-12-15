import { describe, expect, it } from 'vitest';
import { backupSummary, mergeImportedExpenses, openingStockAlreadyImported, parseAmount, planOrderImport, skuRowProblem } from './importChecks';

describe('backupSummary', () => {
  it('counts the known collections in a backup and ignores the rest', () => {
    expect(backupSummary({ skus: [1, 2], orders: [1], foo: [1, 2, 3] })).toEqual([
      { label: 'SKU', count: 2 },
      { label: 'Order', count: 1 },
    ]);
  });

  it('includes consignment delivery notes, which the backup download contains', () => {
    expect(backupSummary({ suratTitip: [1, 2, 3] })).toEqual([{ label: 'Surat titip', count: 3 }]);
  });

  it('returns an empty list for something that is not a backup', () => {
    expect(backupSummary([1, 2])).toEqual([]);
    expect(backupSummary({ name: 'x' })).toEqual([]);
  });
});

describe('parseAmount', () => {
  it('reads Rupiah text and returns null when empty', () => {
    expect(parseAmount('Rp 129.000')).toBe(129000);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount(undefined)).toBeNull();
  });
});

describe('skuRowProblem', () => {
  it('names every missing field instead of filling in a guess', () => {
    expect(skuRowProblem({ sku: '', name: '', price: null, hpp: null })).toBe('kode SKU, nama, harga jual, HPP kosong');
    expect(skuRowProblem({ sku: 'A', name: 'Kaos', price: 100000, hpp: 0 })).toBe('HPP kosong');
    expect(skuRowProblem({ sku: 'A', name: 'Kaos', price: 100000, hpp: 40000 })).toBeNull();
  });
});

describe('planOrderImport', () => {
  const skus = [{ sku: 'K-M', name: 'Kaos M', size: 'M' as const, colorName: 'Hitam', price: 100000, hpp: 40000 }];

  it('builds orders from master prices, honouring price and HPP columns', () => {
    const plan = planOrderImport(
      [{ noOrder: 'INV-1', rows: [{ sku: 'k-m', qty: '2', harga: '', hpp: '' }, { sku: 'K-M', qty: '1', harga: '90000', hpp: '35000' }] }],
      skus,
      new Set(),
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.orders[0].items.map((i) => [i.sku, i.qty, i.hargaSatuan, i.hppSatuan])).toEqual([
      ['K-M', 2, 100000, 40000],
      ['K-M', 1, 90000, 35000],
    ]);
    expect(plan.orders[0].subtotal).toBe(290000);
  });

  it('skips orders already recorded, with unknown or empty SKUs, or a bad quantity', () => {
    const plan = planOrderImport(
      [
        { noOrder: 'INV-OLD', rows: [{ sku: 'K-M', qty: '1', harga: '', hpp: '' }] },
        { noOrder: 'INV-2', rows: [{ sku: 'X-9', qty: '1', harga: '', hpp: '' }] },
        { noOrder: 'INV-3', rows: [{ sku: '', qty: '1', harga: '', hpp: '' }] },
        { noOrder: 'INV-4', rows: [{ sku: 'K-M', qty: 'abc', harga: '', hpp: '' }] },
      ],
      skus,
      new Set(['INV-OLD']),
    );
    expect(plan.orders).toEqual([]);
    expect(plan.skipped).toHaveLength(4);
    expect(plan.skipped[0]).toMatch(/INV-OLD.*sudah ada/);
    expect(plan.skipped[1]).toMatch(/X-9 tidak terdaftar/);
  });
});

describe('openingStockAlreadyImported', () => {
  it('flags a SKU and location that already has an opening balance', () => {
    const existing = [{ sku: 'K-M', lokasi: 'Gudang Utama', referensi: 'MIGRASI-EXCEL-AWAL' }, { sku: 'K-L', lokasi: 'Gudang Utama', referensi: 'PO-1' }];
    expect(openingStockAlreadyImported(existing, 'K-M', 'Gudang Utama')).toBe(true);
    expect(openingStockAlreadyImported(existing, 'K-L', 'Gudang Utama')).toBe(false);
    expect(openingStockAlreadyImported(existing, 'K-M', 'Reseller A')).toBe(false);
  });
});

describe('mergeImportedExpenses', () => {
  const existing = [
    { tanggal: '2026-10-05', jumlah: 50000, deskripsi: 'Listrik' },
    { tanggal: '2026-09-01', jumlah: 20000, deskripsi: 'Wifi' },
  ];

  it('skips rows already recorded when adding', () => {
    const result = mergeImportedExpenses(existing, [{ tanggal: '2026-10-05', jumlah: 50000, deskripsi: 'Listrik' }, { tanggal: '2026-10-06', jumlah: 10000, deskripsi: 'Lakban' }], false);
    expect(result.skipped).toBe(1);
    expect(result.list).toHaveLength(3);
  });

  it('replaces only the months present in the file', () => {
    const result = mergeImportedExpenses(existing, [{ tanggal: '2026-10-07', jumlah: 70000, deskripsi: 'Sewa' }], true);
    expect(result.list.map((e) => e.deskripsi).sort()).toEqual(['Sewa', 'Wifi']);
    expect(result.skipped).toBe(0);
  });
});
