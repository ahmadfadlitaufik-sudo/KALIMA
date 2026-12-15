import { describe, expect, it } from 'vitest';
import { applyCashEntries, cancelledOrderFeeRefunds, paymentCorrection, cancelledOrderNet, cashPosTotal, currentPeriodProfit, manualCashCategory, nextJournalNo, opexEditEntries, pickPaymentAccount, purchaseOrderPosition, retainedCancelledIncome, reversalEntries } from './cashLedger';

const account = (id: string, saldo: number) => ({ id, nama: id.toUpperCase(), tipe: 'bank' as const, saldo });
const entry = (accountId: string, tipe: 'masuk' | 'keluar', jumlah: number) => ({
  accountId,
  tipe,
  jumlah,
  kategori: 'Uji',
  deskripsi: 'uji',
  tanggal: '2026-12-15',
  waktu: '10:00',
  dicatatOleh: 'Owner',
});

describe('applyCashEntries', () => {
  it('chains several movements on one account so none overwrites another', () => {
    const result = applyCashEntries([account('bsi', 1000), account('kas', 50)], [entry('bsi', 'masuk', 500), entry('bsi', 'keluar', 30), entry('bsi', 'keluar', 20)]);
    expect(result.accounts.find((a) => a.id === 'bsi')?.saldo).toBe(1450);
    expect(result.accounts.find((a) => a.id === 'kas')?.saldo).toBe(50);
    expect(result.mutations.map((m) => m.saldoSetelah)).toEqual([1500, 1470, 1450]);
    expect(new Set(result.mutations.map((m) => m.id)).size).toBe(3);
  });

  it('skips entries for unknown accounts or non-positive amounts', () => {
    const accounts = [account('bsi', 1000)];
    const result = applyCashEntries(accounts, [entry('hilang', 'masuk', 500), entry('bsi', 'keluar', 0)]);
    expect(result.mutations).toEqual([]);
    expect(result.accounts).toBe(accounts);
  });

  it('keeps the profit-and-loss position on the mutation', () => {
    const result = applyCashEntries([account('bsi', 0)], [{ ...entry('bsi', 'masuk', 100), pos: 'modal' as const }]);
    expect(result.mutations[0].pos).toBe('modal');
  });
});

describe('opexEditEntries', () => {
  it('records only the difference when the account stays the same', () => {
    expect(opexEditEntries({ accountId: 'bsi', jumlah: 100 }, { accountId: 'bsi', jumlah: 150 })).toEqual([{ accountId: 'bsi', tipe: 'keluar', jumlah: 50 }]);
    expect(opexEditEntries({ accountId: 'bsi', jumlah: 150 }, { accountId: 'bsi', jumlah: 100 })).toEqual([{ accountId: 'bsi', tipe: 'masuk', jumlah: 50 }]);
    expect(opexEditEntries({ accountId: 'bsi', jumlah: 100 }, { accountId: 'bsi', jumlah: 100 })).toEqual([]);
  });

  it('returns the old amount and takes the new one when the account changes', () => {
    expect(opexEditEntries({ accountId: 'bsi', jumlah: 100 }, { accountId: 'kas', jumlah: 120 })).toEqual([
      { accountId: 'bsi', tipe: 'masuk', jumlah: 100 },
      { accountId: 'kas', tipe: 'keluar', jumlah: 120 },
    ]);
    expect(opexEditEntries({ jumlah: 100 }, { accountId: 'kas', jumlah: 100 })).toEqual([{ accountId: 'kas', tipe: 'keluar', jumlah: 100 }]);
    expect(opexEditEntries({ accountId: 'bsi', jumlah: 100 }, { jumlah: 100 })).toEqual([{ accountId: 'bsi', tipe: 'masuk', jumlah: 100 }]);
  });
});

describe('manualCashCategory', () => {
  it('classifies every manual category, and expenses become OPEX', () => {
    expect(manualCashCategory('Pendapatan Lain-lain')?.pos).toBe('pendapatan_lain');
    expect(manualCashCategory('Setoran Modal / Investor')?.pos).toBe('modal');
    expect(manualCashCategory('Prive / Ambil Pribadi Owner')?.pos).toBe('prive');
    expect(manualCashCategory('Transport / BBM / Parkir')?.pos).toBe('beban');
    expect(manualCashCategory('Penjualan Tunai / COD')).toBeUndefined();
  });
});

describe('cashPosTotal', () => {
  const m = (pos: string | undefined, tanggal: string, jumlah: number) => ({ pos, tanggal, jumlah, tipe: 'masuk' });
  it('sums one position within an inclusive date range', () => {
    const mutations = [m('pendapatan_lain', '2026-11-30', 10), m('pendapatan_lain', '2026-12-01', 20), m('modal', '2026-12-02', 40), m(undefined, '2026-12-03', 80), m('pendapatan_lain', '2026-12-31', 5)];
    expect(cashPosTotal(mutations, 'pendapatan_lain', { start: '2026-12-01', end: '2026-12-31' })).toBe(25);
    expect(cashPosTotal(mutations, 'pendapatan_lain', {})).toBe(35);
    expect(cashPosTotal(mutations, 'modal', { end: '2026-12-01' })).toBe(0);
  });
});

describe('currentPeriodProfit', () => {
  const order = (tanggal: string, statusOrder = 'selesai') => ({ tanggal, statusOrder, totalTagihan: 1100, ongkir: 100, totalHpp: 600, adminFeeAmount: 50 });
  const orders = [order('2026-11-19'), order('2026-11-20'), order('2026-12-01', 'batal')];
  const opex = [{ tanggal: '2026-11-19', jumlah: 70 }, { tanggal: '2026-11-21', jumlah: 30 }];
  const mutations = [{ pos: 'pendapatan_lain', tanggal: '2026-11-25', jumlah: 15, tipe: 'masuk' }];

  it('counts sales, costs and other income from the opening date onward', () => {
    expect(currentPeriodProfit(orders, opex, mutations, '2026-11-20')).toBe(1000 - 600 - 50 - 30 + 15);
  });

  it('counts everything when no opening date is set', () => {
    expect(currentPeriodProfit(orders, opex, mutations)).toBe(2 * (1000 - 600 - 50) - 100 + 15);
  });
});

describe('reversalEntries', () => {
  const m = (accountId: string, tipe: string, jumlah: number, referensi?: string) => ({ accountId, tipe, jumlah, referensi });
  it('nets the cash a deleted record moved, per account, into one undoing movement each', () => {
    const mutations = [
      m('bsi', 'masuk', 500, 'Order #A1'),
      m('bsi', 'keluar', 30, 'Order #A1'),
      m('kas', 'masuk', 100, 'Order #A1'),
      m('bsi', 'keluar', 100, 'Batal #A1'),
      m('bsi', 'masuk', 999, 'Order #B2'),
      m('kas', 'keluar', 100, 'Order #A1'),
    ];
    expect(reversalEntries(mutations, ['Order #A1', 'Batal #A1'])).toEqual([{ accountId: 'bsi', tipe: 'keluar', jumlah: 370 }]);
  });

  it('treats an outgoing transfer as money out', () => {
    expect(reversalEntries([m('bsi', 'transfer', 50, 'PO-1')], ['PO-1'])).toEqual([{ accountId: 'bsi', tipe: 'masuk', jumlah: 50 }]);
  });
});

describe('nextJournalNo', () => {
  it('continues after the highest number of that month, even after deletions', () => {
    const entries = [{ noJurnal: 'JU-202612-0001' }, { noJurnal: 'JU-202612-0004' }, { noJurnal: 'JU-202611-0009' }];
    expect(nextJournalNo(entries, '2026-12-15')).toBe('JU-202612-0005');
    expect(nextJournalNo(entries, '2027-01-02')).toBe('JU-202701-0001');
  });
});

describe('purchaseOrderPosition', () => {
  const po = (statusPO: string, jumlahTerbayar: number, totalQtyDiterima = 0) => ({ statusPO, totalTagihan: 1000, jumlahTerbayar, totalQtyPesan: 10, totalQtyDiterima });
  it('owes the vendor only for goods already received; money paid ahead is a prepayment', () => {
    expect(purchaseOrderPosition([po('dipesan', 300)])).toEqual({ hutangVendor: 0, uangMukaVendor: 300 });
    expect(purchaseOrderPosition([po('diterima', 300, 10)])).toEqual({ hutangVendor: 700, uangMukaVendor: 0 });
    expect(purchaseOrderPosition([po('diterima_sebagian', 300, 5)])).toEqual({ hutangVendor: 200, uangMukaVendor: 0 });
    expect(purchaseOrderPosition([po('diterima_sebagian', 800, 5)])).toEqual({ hutangVendor: 0, uangMukaVendor: 300 });
    expect(purchaseOrderPosition([po('batal', 300)])).toEqual({ hutangVendor: 0, uangMukaVendor: 0 });
  });
});

describe('pickPaymentAccount', () => {
  const accounts = [
    { id: 'kas', nama: 'Kas Tunai', tipe: 'tunai', isDefault: false },
    { id: 'bsi', nama: 'BSI Kalima', tipe: 'bank', isDefault: true },
    { id: 'bca', nama: 'BCA Bisnis', tipe: 'bank' },
  ];
  it('uses the chosen account first', () => {
    expect(pickPaymentAccount(accounts, 'kas', 'Transfer BCA')?.id).toBe('kas');
  });
  it('matches the payment method when no account was chosen', () => {
    expect(pickPaymentAccount(accounts, undefined, 'Transfer BCA')?.id).toBe('bca');
    expect(pickPaymentAccount(accounts, '', 'Tunai')?.id).toBe('kas');
  });
  it('falls back to the main account instead of skipping the cash entry', () => {
    expect(pickPaymentAccount(accounts, undefined, 'Transfer Mandiri')?.id).toBe('bsi');
    expect(pickPaymentAccount(accounts, 'hilang', 'QRIS')?.id).toBe('bsi');
  });
});

describe('retainedCancelledIncome', () => {
  const order = (statusOrder: string, danaDitahan: number | undefined, tanggal: string, tanggalBatal?: string) => ({ statusOrder, danaDitahan, tanggal, tanggalBatal });
  it('counts money kept from cancelled orders on the cancellation date', () => {
    const orders = [order('batal', 300, '2026-11-28', '2026-12-02'), order('batal', 200, '2026-12-05'), order('selesai', 999, '2026-12-05'), order('batal', undefined, '2026-12-06')];
    expect(retainedCancelledIncome(orders, { start: '2026-12-01', end: '2026-12-31' })).toBe(500);
    expect(retainedCancelledIncome(orders, { end: '2026-11-30' })).toBe(0);
  });

  it('is part of the balance-sheet profit', () => {
    expect(currentPeriodProfit([{ tanggal: '2026-12-01', tanggalBatal: '2026-12-02', statusOrder: 'batal', totalTagihan: 1000, danaDitahan: 250 }], [], [], '2026-12-01')).toBe(250);
  });
});

describe('cancelledOrderFeeRefunds', () => {
  const mutation = (accountId: string, kategori: string, jumlah: number, referensi = 'Order #S-1', tipe: 'masuk' | 'keluar' = 'keluar') => ({ accountId, kategori, jumlah, referensi, tipe });
  it('returns the shipping and marketplace fees an order took out of cash, per account', () => {
    const mutations = [
      mutation('kas', 'Biaya Pengiriman (Ongkir)', 15000),
      mutation('bsi', 'Biaya Admin Marketplace', 4000),
      mutation('bsi', 'Penjualan Order', 100000, 'Order #S-1', 'masuk'),
      mutation('kas', 'Biaya Pengiriman (Ongkir)', 9000, 'Order #S-2'),
    ];
    const fees = cancelledOrderFeeRefunds(mutations, 'S-1');
    expect(fees.ongkir).toEqual([{ accountId: 'kas', tipe: 'masuk', jumlah: 15000 }]);
    expect(fees.admin).toEqual([{ accountId: 'bsi', tipe: 'masuk', jumlah: 4000 }]);
  });

  it('returns nothing when the fees were not paid from cash', () => {
    expect(cancelledOrderFeeRefunds([], 'S-1')).toEqual({ ongkir: [], admin: [] });
  });
});

describe('cancelledOrderNet', () => {
  it('nets kept money against fees that were not returned to cash', () => {
    expect(cancelledOrderNet({ danaDitahan: 500, biayaHangus: 200 })).toBe(300);
    expect(cancelledOrderNet({ biayaHangus: 200 })).toBe(-200);
    expect(retainedCancelledIncome([{ statusOrder: 'batal', tanggal: '2026-12-05', biayaHangus: 150 }], {})).toBe(-150);
  });
});

describe('paymentCorrection', () => {
  it('turns a change in the paid amount into one cash movement for the difference', () => {
    expect(paymentCorrection(100000, 150000)).toEqual({ tipe: 'masuk', jumlah: 50000 });
    expect(paymentCorrection(150000, 100000)).toEqual({ tipe: 'keluar', jumlah: 50000 });
    expect(paymentCorrection(100000, 100000)).toBeNull();
  });
});
