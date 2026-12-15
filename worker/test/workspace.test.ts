import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { call, loginAs, setupOwner } from './helpers';
import { hashPassword } from '../crypto';
import { decodeDoc } from '../workspace';

const put = async (cookie: string, id: string, data: unknown) =>
  call('PUT', `/api/workspace/${id}`, { data }, cookie);

const createAdmin = async (): Promise<string> => {
  const salt = '00112233445566778899aabbccddeeff';
  await env.DB.prepare(
    `INSERT INTO users (email, name, role, active, password_hash, salt, created_at) VALUES ('siti@kalima.id', 'Siti', 'admin', 1, ?, ?, ?)`,
  )
    .bind(await hashPassword('Admin#Kalima1', salt), salt, new Date().toISOString())
    .run();
  return loginAs('siti@kalima.id', 'Admin#Kalima1');
};

describe('workspace API', () => {
  it('requires a session for all three endpoints', async () => {
    expect((await call('GET', '/api/workspace')).status).toBe(401);
    expect((await call('GET', '/api/workspace/versions')).status).toBe(401);
    expect((await call('PUT', '/api/workspace/orders', { data: {} })).status).toBe(401);
  });

  it('round-trips data and bumps the version on every save', async () => {
    const cookie = await setupOwner();

    expect(await (await put(cookie, 'orders', { orders: [{ id: 'o1' }] })).json()).toMatchObject({ version: 1 });
    expect(await (await put(cookie, 'orders', { orders: [] })).json()).toMatchObject({ version: 2 });

    const all = (await (await call('GET', '/api/workspace', undefined, cookie)).json()) as {
      docs: Record<string, { data: unknown; version: number; updatedAt: string }>;
    };
    expect(all.docs.orders).toMatchObject({ data: { orders: [] }, version: 2 });
    expect(typeof all.docs.orders.updatedAt).toBe('string');
    expect(await (await call('GET', '/api/workspace/versions', undefined, cookie)).json()).toEqual({ versions: { orders: 2 } });
  });

  it('records who saved last', async () => {
    const cookie = await setupOwner();

    await put(cookie, 'master', { skus: [] });

    const row = await env.DB.prepare("SELECT updated_by FROM workspace_docs WHERE id = 'master'").first<{ updated_by: string }>();
    expect(row?.updated_by).toBe('ahmadfadlitaufik@gmail.com');
  });

  it('rejects an unknown document id with 404', async () => {
    const cookie = await setupOwner();

    expect((await put(cookie, 'main', {})).status).toBe(404);
  });

  it('rejects a body over 10,000,000 bytes with 413', async () => {
    const cookie = await setupOwner();
    const bigData = { orders: ['x'.repeat(10_000_001)] };

    const res = await put(cookie, 'orders', bigData);

    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toMatch(/^Data terlalu besar/);
  });

  it('stores documents compressed so a 3 MB orders list still saves and round-trips', async () => {
    const cookie = await setupOwner();
    const orders = Array.from({ length: 4000 }, (_, i) => ({ id: `o${i}`, catatan: 'Kaos polos 210 GSM hitam XL '.repeat(25) }));

    const res = await put(cookie, 'orders', { orders });

    expect(res.status).toBe(200);
    const raw = await env.DB.prepare("SELECT data FROM workspace_docs WHERE id = 'orders'").first<{ data: string }>();
    expect(raw!.data.startsWith('gz:')).toBe(true);
    expect(raw!.data.length).toBeLessThan(1_000_000);
    const all = (await (await call('GET', '/api/workspace', undefined, cookie)).json()) as { docs: Record<string, { data: { orders: unknown[] } }> };
    expect(all.docs.orders.data.orders).toEqual(orders);
  });

  it('still reads documents saved before compression', async () => {
    const cookie = await setupOwner();
    await env.DB.prepare("INSERT INTO workspace_docs (id, data, version, updated_at) VALUES ('orders', '{\"orders\":[{\"id\":\"lama\"}]}', 3, 'x')").run();

    const all = (await (await call('GET', '/api/workspace', undefined, cookie)).json()) as { docs: Record<string, { data: unknown }> };

    expect(all.docs.orders.data).toEqual({ orders: [{ id: 'lama' }] });
  });

  it('rejects data that stays over the storage limit after compression with 413', async () => {
    const cookie = await setupOwner();
    const noise = Array.from({ length: 24 }, () => Array.from(crypto.getRandomValues(new Uint8Array(65_536)), (b) => b.toString(16).padStart(2, '0')).join('')).join('');

    const res = await put(cookie, 'orders', { orders: [{ id: noise }] });

    expect(res.status).toBe(413);
  });

  it('rejects data that is not an object with 400', async () => {
    const cookie = await setupOwner();

    expect((await put(cookie, 'orders', [1, 2])).status).toBe(400);
    expect((await put(cookie, 'orders', 'teks')).status).toBe(400);
  });

  it('lets an admin save (owner-only is not enforced here)', async () => {
    await setupOwner();
    const adminCookie = await createAdmin();

    expect((await put(adminCookie, 'finance', { cashAccounts: [] })).status).toBe(200);
  });

  it('rejects a save based on an outdated version with 409 and keeps the newer data', async () => {
    const cookie = await setupOwner();
    await put(cookie, 'orders', { orders: [{ id: 'a' }] });
    await call('PUT', '/api/workspace/orders', { data: { orders: [{ id: 'a' }, { id: 'b' }] }, baseVersion: 1 }, cookie);

    const stale = await call('PUT', '/api/workspace/orders', { data: { orders: [{ id: 'c' }] }, baseVersion: 1 }, cookie);

    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ version: 2 });
    const all = (await (await call('GET', '/api/workspace', undefined, cookie)).json()) as { docs: Record<string, { data: unknown }> };
    expect(all.docs.orders.data).toEqual({ orders: [{ id: 'a' }, { id: 'b' }] });
  });

  it('rejects a baseVersion of 0 when the document already exists', async () => {
    const cookie = await setupOwner();
    await put(cookie, 'master', { skus: [] });

    const res = await call('PUT', '/api/workspace/master', { data: { skus: [{ sku: 'x' }] }, baseVersion: 0 }, cookie);

    expect(res.status).toBe(409);
  });

  it('accepts baseVersion 0 for a document that does not exist yet', async () => {
    const cookie = await setupOwner();

    const res = await call('PUT', '/api/workspace/finance', { data: { cashAccounts: [] }, baseVersion: 0 }, cookie);

    expect(await res.json()).toMatchObject({ version: 1 });
  });

  describe('owner-only data', () => {
    const storedData = async (id: string) =>
      decodeDoc((await env.DB.prepare('SELECT data FROM workspace_docs WHERE id = ?').bind(id).first<{ data: string }>())!.data);

    it('keeps SKU, series and BOM (HPP) unchanged when an admin saves master', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'master', { series: [{ id: 's1' }], skus: [{ sku: 'A', hpp: 50000 }], bomItems: [{ id: 'b1', biayaPerUnit: 500 }], customers: [] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'master', { series: [], skus: [{ sku: 'A', hpp: 1 }], bomItems: [], customers: [{ id: 'c1' }] });

      expect(await storedData('master')).toEqual({
        series: [{ id: 's1' }],
        skus: [{ sku: 'A', hpp: 50000 }],
        bomItems: [{ id: 'b1', biayaPerUnit: 500 }],
        customers: [{ id: 'c1' }],
      });
    });

    it('hides the balance sheet and fixed assets from admins and ignores their changes', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'finance', { cashAccounts: [], fixedAssets: [{ id: 'f1' }], balanceSheetConfig: { modal: 10 } });
      const adminCookie = await createAdmin();

      const seen = (await (await call('GET', '/api/workspace', undefined, adminCookie)).json()) as { docs: Record<string, { data: object }> };
      expect(seen.docs.finance.data).toEqual({ cashAccounts: [] });

      await put(adminCookie, 'finance', { cashAccounts: [{ id: 'k1' }], fixedAssets: [], balanceSheetConfig: { modal: 0 } });
      expect(await storedData('finance')).toEqual({ cashAccounts: [{ id: 'k1' }], fixedAssets: [{ id: 'f1' }], balanceSheetConfig: { modal: 10 } });

      const ownerSees = (await (await call('GET', '/api/workspace', undefined, ownerCookie)).json()) as { docs: Record<string, { data: object }> };
      expect(ownerSees.docs.finance.data).toMatchObject({ fixedAssets: [{ id: 'f1' }] });
    });

    it('lets admins add cash-book entries and tick reconciliation, but not change or delete existing ones', async () => {
      const ownerCookie = await setupOwner();
      const m1 = { id: 'm1', jumlah: 500, tipe: 'masuk', kategori: 'Saldo Awal' };
      const m2 = { id: 'm2', jumlah: 70, tipe: 'keluar', kategori: 'Biaya' };
      await put(ownerCookie, 'finance', { cashMutations: [m2, m1] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'finance', {
        cashMutations: [
          { id: 'm3', jumlah: 20, tipe: 'masuk', kategori: 'Pendapatan Lain-lain' },
          { ...m1, jumlah: 5, isReconciled: true, reconciledAt: '2026-12-15T01:00:00.000Z' },
        ],
      });

      expect(await storedData('finance')).toEqual({
        cashMutations: [
          { id: 'm3', jumlah: 20, tipe: 'masuk', kategori: 'Pendapatan Lain-lain' },
          { ...m1, isReconciled: true, reconciledAt: '2026-12-15T01:00:00.000Z' },
          m2,
        ],
      });
    });

    it('derives cash balances for admins from the stored balance plus their new cash-book entries', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'finance', {
        cashAccounts: [{ id: 'bsi', saldo: 1000 }, { id: 'kas', saldo: 300 }, { id: 'lama', saldo: 50 }],
        cashMutations: [{ id: 'm1', accountId: 'bsi', jumlah: 1000, tipe: 'masuk' }],
      });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'finance', {
        cashAccounts: [{ id: 'bsi', saldo: 999999 }, { id: 'kas', saldo: 0 }, { id: 'baru', saldo: 5000 }],
        cashMutations: [
          { id: 'm2', accountId: 'bsi', jumlah: 200, tipe: 'masuk' },
          { id: 'm3', accountId: 'bsi', jumlah: 50, tipe: 'transfer', targetAccountId: 'kas' },
          { id: 'm4', accountId: 'kas', jumlah: 50, tipe: 'masuk' },
          { id: 'm5', accountId: 'baru', jumlah: 70, tipe: 'masuk' },
          { id: 'm6', accountId: 'kas', jumlah: -999, tipe: 'keluar' },
          { id: 'm1', accountId: 'bsi', jumlah: 1000, tipe: 'masuk' },
        ],
      });

      const stored = (await storedData('finance')) as { cashAccounts: { id: string; saldo: number }[] };
      expect(stored.cashAccounts).toEqual([
        { id: 'bsi', saldo: 1150 },
        { id: 'kas', saldo: 350 },
        { id: 'baru', saldo: 70 },
        { id: 'lama', saldo: 50 },
      ]);
    });

    it('keeps cash balances and the cash book when an admin sends accounts without mutations', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'finance', { cashAccounts: [{ id: 'bsi', saldo: 1000 }], cashMutations: [{ id: 'm1', accountId: 'bsi', jumlah: 1000, tipe: 'masuk' }] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'finance', { cashAccounts: [{ id: 'bsi', saldo: 5 }] });

      expect(await storedData('finance')).toEqual({
        cashAccounts: [{ id: 'bsi', saldo: 1000 }],
        cashMutations: [{ id: 'm1', accountId: 'bsi', jumlah: 1000, tipe: 'masuk' }],
      });
    });

    it('stops admins from deleting orders or cancelling them without the owner', async () => {
      const ownerCookie = await setupOwner();
      const o1 = { id: 'o1', noOrder: 'ORD-1', statusOrder: 'selesai', totalTagihan: 100 };
      const o2 = { id: 'o2', noOrder: 'ORD-2', statusOrder: 'selesai', totalTagihan: 200 };
      const o3 = { id: 'o3', noOrder: 'ORD-3', statusOrder: 'batal', totalTagihan: 300 };
      await put(ownerCookie, 'orders', { orders: [o1, o2, o3] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'orders', {
        orders: [
          { id: 'o4', noOrder: 'ORD-4', statusOrder: 'selesai', totalTagihan: 50 },
          { ...o1, totalTagihan: 150, statusOrder: 'menunggu_approval_batal' },
          { ...o2, statusOrder: 'batal' },
          { ...o3, statusOrder: 'selesai' },
        ],
      });

      expect(await storedData('orders')).toEqual({
        orders: [{ id: 'o4', noOrder: 'ORD-4', statusOrder: 'selesai', totalTagihan: 50 }, { ...o1, totalTagihan: 150, statusOrder: 'menunggu_approval_batal' }, o2, o3],
      });
    });

    it('lets admins add stock movements and redo sales lines, but not change or delete other movements', async () => {
      const ownerCookie = await setupOwner();
      const masuk = { id: 'm1', tipe: 'masuk', qty: 10, sku: 'A' };
      const opname = { id: 'm2', tipe: 'opname', qty: -3, sku: 'A' };
      const jual = { id: 'sm-ord-o1-0', tipe: 'jual', qty: -2, sku: 'A' };
      const jualLama = { id: 'sm-ord-o1-1', tipe: 'jual', qty: -1, sku: 'B' };
      await put(ownerCookie, 'stock_movements', { stockMovements: [jualLama, jual, opname, masuk] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'stock_movements', {
        stockMovements: [{ id: 'm3', tipe: 'reject', qty: -1, sku: 'A' }, { ...jual, qty: -5 }, { ...masuk, qty: 99 }],
      });

      expect(await storedData('stock_movements')).toEqual({
        stockMovements: [{ id: 'm3', tipe: 'reject', qty: -1, sku: 'A' }, { ...jual, qty: -5 }, masuk, opname],
      });
    });

    it('still lets the owner rewrite the cash book', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'finance', { cashMutations: [{ id: 'm1', jumlah: 500 }] });
      await put(ownerCookie, 'finance', { cashMutations: [{ id: 'm1', jumlah: 5 }] });
      expect(await storedData('finance')).toEqual({ cashMutations: [{ id: 'm1', jumlah: 5 }] });
    });

    it('only appends to the audit log and stamps new entries with the saver', async () => {
      const ownerCookie = await setupOwner();
      await put(ownerCookie, 'audit_logs', { auditLogs: [{ id: 'a1', userName: 'Fadli', userRole: 'owner', detail: 'asli' }] });
      const adminCookie = await createAdmin();

      await put(adminCookie, 'audit_logs', {
        auditLogs: [
          { id: 'a2', userName: 'Palsu', userRole: 'owner', detail: 'baru' },
          { id: 'a1', userName: 'Fadli', userRole: 'owner', detail: 'diubah' },
        ],
      });
      await put(adminCookie, 'audit_logs', { auditLogs: [] });

      expect(await storedData('audit_logs')).toEqual({
        auditLogs: [
          { id: 'a2', userName: 'Siti', userRole: 'admin', detail: 'baru' },
          { id: 'a1', userName: 'Fadli', userRole: 'owner', detail: 'asli' },
        ],
      });
    });
  });
});
