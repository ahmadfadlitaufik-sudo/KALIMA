import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { OWNER_EMAIL, OWNER_PASSWORD, call, loginAs, setupOwner } from './helpers';
import { hashPassword } from '../crypto';
import { decodeDoc } from '../workspace';

const save = async (cookie: string, id: string, data: unknown, baseVersion?: number) =>
  call('PUT', `/api/workspace/${id}`, baseVersion === undefined ? { data } : { data, baseVersion }, cookie);

const orders = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `o${index}` }));

const createAdmin = async (): Promise<string> => {
  const salt = '00112233445566778899aabbccddeeff';
  await env.DB.prepare(
    `INSERT INTO users (email, name, role, active, password_hash, salt, created_at) VALUES ('siti@kalima.id', 'Siti', 'admin', 1, ?, ?, ?)`,
  )
    .bind(await hashPassword('Admin#Kalima1', salt), salt, new Date().toISOString())
    .run();
  return loginAs('siti@kalima.id', 'Admin#Kalima1');
};

const storedOrders = async (): Promise<unknown> => {
  const row = await env.DB.prepare("SELECT data FROM workspace_docs WHERE id = 'orders'").first<{ data: string }>();
  return (await decodeDoc(row!.data)).orders;
};

describe('document history', () => {
  it('archives the previous version on every save', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'orders', { orders: [{ id: 'lama' }] }, 0);
    await save(cookie, 'orders', { orders: [{ id: 'baru' }] }, 1);

    const row = await env.DB.prepare("SELECT version, data, updated_by FROM workspace_history WHERE doc_id = 'orders'").first<{
      version: number;
      data: string;
      updated_by: string;
    }>();
    expect(row?.version).toBe(1);
    expect(row?.updated_by).toBe(OWNER_EMAIL);
    expect(await decodeDoc(row!.data)).toEqual({ orders: [{ id: 'lama' }] });
  });

  it('does not archive anything when the save loses a version conflict', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'orders', { orders: [{ id: 'a' }] }, 0);
    await save(cookie, 'orders', { orders: [{ id: 'b' }] }, 1);

    expect((await save(cookie, 'orders', { orders: [{ id: 'c' }] }, 1)).status).toBe(409);

    const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM workspace_history').first<{ total: number }>();
    expect(count?.total).toBe(1);
  });

  it('lets the Owner list and restore an archived version', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'orders', { orders: [{ id: 'benar' }] }, 0);
    await save(cookie, 'orders', { orders: [{ id: 'salah' }] }, 1);

    const list = (await (await call('GET', '/api/workspace/history/orders', undefined, cookie)).json()) as {
      versions: { version: number; updatedBy: string }[];
    };
    expect(list.versions.map((entry) => entry.version)).toEqual([1]);

    const restored = await call('POST', '/api/workspace/history/orders/1/restore', undefined, cookie);
    expect(restored.status).toBe(200);
    expect(await restored.json()).toMatchObject({ version: 3 });
    expect(await storedOrders()).toEqual([{ id: 'benar' }]);
  });

  it('keeps history and restore away from staff', async () => {
    const owner = await setupOwner();
    await save(owner, 'orders', { orders: [{ id: 'a' }] }, 0);
    await save(owner, 'orders', { orders: [{ id: 'b' }] }, 1);
    const admin = await createAdmin();

    expect((await call('GET', '/api/workspace/history/orders', undefined, admin)).status).toBe(403);
    expect((await call('POST', '/api/workspace/history/orders/1/restore', undefined, admin)).status).toBe(403);
  });

  it('answers 404 for a version that is not archived', async () => {
    const cookie = await setupOwner();

    expect((await call('POST', '/api/workspace/history/orders/9/restore', undefined, cookie)).status).toBe(404);
  });
});

describe('save validation', () => {
  it('rejects a list field that is not a list', async () => {
    const cookie = await setupOwner();

    expect((await save(cookie, 'orders', { orders: 'kosong' }, 0)).status).toBe(400);
  });

  it('rejects list entries that are not records', async () => {
    const cookie = await setupOwner();

    expect((await save(cookie, 'master', { skus: [42] }, 0)).status).toBe(400);
  });

  it('accepts the text list of custom expense categories', async () => {
    const cookie = await setupOwner();

    expect((await save(cookie, 'finance', { customOpexCategories: ['Iklan'] }, 0)).status).toBe(200);
  });

  it('keeps a stored list when a save leaves the field out', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'master', { skus: [{ sku: 'A' }], customers: [{ id: 'c1' }] }, 0);

    await save(cookie, 'master', { skus: [{ sku: 'A' }, { sku: 'B' }] }, 1);

    const row = await env.DB.prepare("SELECT data FROM workspace_docs WHERE id = 'master'").first<{ data: string }>();
    expect(await decodeDoc(row!.data)).toMatchObject({ customers: [{ id: 'c1' }] });
  });

  it('refuses a save that drops more than half of a list of 10 or more', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'orders', { orders: orders(20) }, 0);

    const res = await save(cookie, 'orders', { orders: orders(5) }, 1);

    expect(res.status).toBe(422);
    expect(await storedOrders()).toHaveLength(20);
  });

  it('allows ordinary deletions from a large list', async () => {
    const cookie = await setupOwner();
    await save(cookie, 'orders', { orders: orders(20) }, 0);

    expect((await save(cookie, 'orders', { orders: orders(15) }, 1)).status).toBe(200);
  });

  it('refuses the same mass drop from staff even without a base version', async () => {
    const owner = await setupOwner();
    await save(owner, 'orders', { orders: orders(20) }, 0);
    const admin = await createAdmin();

    expect((await save(admin, 'orders', { orders: [] })).status).toBe(422);
  });
});

describe('audit trail overflow', () => {
  it('moves entries pushed past the limit into the archive instead of dropping them', async () => {
    const cookie = await setupOwner();
    const entries = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ id: `log-${from + index}`, detail: 'x' }));
    await save(cookie, 'audit_logs', { auditLogs: entries(0, 1000) }, 0);

    await save(cookie, 'audit_logs', { auditLogs: entries(1000, 3) }, 1);

    const archived = await env.DB.prepare('SELECT id, data FROM audit_archive ORDER BY id').all<{ id: string; data: string }>();
    expect(archived.results).toHaveLength(3);
    expect(JSON.parse(archived.results[0].data)).toMatchObject({ detail: 'x' });
  });
});

describe('password change', () => {
  it('ends every other session of the user but keeps the current one', async () => {
    const current = await setupOwner();
    const other = await loginAs(OWNER_EMAIL, OWNER_PASSWORD);

    const res = await call('POST', '/api/auth/password', { currentPassword: OWNER_PASSWORD, newPassword: 'Sandi#Baru2026' }, current);

    expect(res.status).toBe(204);
    expect((await call('GET', '/api/auth/me', undefined, current)).status).toBe(200);
    expect((await call('GET', '/api/auth/me', undefined, other)).status).toBe(401);
  });
});
