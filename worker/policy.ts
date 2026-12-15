import type { WorkspaceDocId } from './workspace';
import { SessionUser } from './types';

type DocData = Record<string, unknown>;

/** Bagian yang hanya boleh diubah Owner; simpanan staf untuk bagian ini diabaikan. */
const OWNER_ONLY_FIELDS: Partial<Record<WorkspaceDocId, string[]>> = {
  master: ['series', 'skus', 'bomItems'],
  finance: ['fixedAssets', 'balanceSheetConfig'],
};

/** Bagian yang tidak dikirim ke staf sama sekali. */
const HIDDEN_FROM_STAFF: Partial<Record<WorkspaceDocId, string[]>> = {
  finance: ['fixedAssets', 'balanceSheetConfig'],
};

/** Jumlah entri jejak audit yang disimpan server (terbaru lebih dulu). */
export const AUDIT_LOG_LIMIT = 1000;

const isOwner = (user: SessionUser): boolean => user.role === 'owner';

/** Data yang boleh dilihat user ini. */
export const applyReadPolicy = (id: WorkspaceDocId, data: DocData, user: SessionUser): DocData => {
  const hidden = isOwner(user) ? [] : HIDDEN_FROM_STAFF[id] ?? [];
  if (hidden.length === 0) {
    return data;
  }
  const visible = { ...data };
  for (const field of hidden) {
    delete visible[field];
  }
  return visible;
};

/** Jejak audit hanya bertambah: entri lama tidak bisa diubah/dihapus; entri baru dicap nama & peran penyimpan. */
const appendAuditLogs = (incoming: DocData, stored: DocData | null, user: SessionUser): DocData => {
  const existing = Array.isArray(stored?.auditLogs) ? (stored!.auditLogs as DocData[]) : [];
  const existingIds = new Set(existing.map((entry) => String(entry?.id ?? '')));
  const added: DocData[] = [];
  for (const entry of Array.isArray(incoming.auditLogs) ? (incoming.auditLogs as unknown[]) : []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const id = String((entry as DocData).id ?? '');
    if (!id || existingIds.has(id)) {
      continue;
    }
    existingIds.add(id);
    added.push({ ...(entry as DocData), userName: user.name, userRole: user.role });
  }
  return { ...incoming, auditLogs: [...added, ...existing].slice(0, AUDIT_LOG_LIMIT) };
};

/** Kolom mutasi kas yang boleh diubah staf pada entri lama (centang rekonsiliasi). */
const RECONCILIATION_FIELDS = ['isReconciled', 'reconciledSessionId', 'reconciledAt'];

/**
 * Buku kas untuk staf hanya bertambah: entri baru diterima, entri lama tidak bisa diubah/dihapus
 * kecuali tanda rekonsiliasinya. Entri lama yang hilang dari kiriman dikembalikan di akhir daftar.
 */
const appendCashMutations = (incoming: DocData, stored: DocData | null): DocData => {
  if (!Array.isArray(incoming.cashMutations)) {
    return incoming;
  }
  const existing = Array.isArray(stored?.cashMutations) ? (stored!.cashMutations as DocData[]) : [];
  const byId = new Map(existing.map((entry) => [String(entry?.id ?? ''), entry]));
  const seen = new Set<string>();
  const result: DocData[] = [];
  const added: DocData[] = [];
  for (const entry of incoming.cashMutations as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const id = String((entry as DocData).id ?? '');
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const original = byId.get(id);
    if (!original) {
      result.push(entry as DocData);
      added.push(entry as DocData);
      continue;
    }
    const kept: DocData = { ...original };
    for (const field of RECONCILIATION_FIELDS) {
      if (field in (entry as DocData)) {
        kept[field] = (entry as DocData)[field];
      } else {
        delete kept[field];
      }
    }
    result.push(kept);
  }
  for (const entry of existing) {
    if (!seen.has(String(entry?.id ?? ''))) {
      result.push(entry);
    }
  }
  return deriveCashBalances({ ...incoming, cashMutations: result }, stored, added);
};

/** Pengaruh satu mutasi baru pada saldo akunnya: masuk menambah, keluar/transfer mengurangi; nominal tidak sah diabaikan. */
const mutationEffect = (entry: DocData): number => {
  const jumlah = Number(entry.jumlah);
  if (!Number.isFinite(jumlah) || jumlah <= 0) {
    return 0;
  }
  return entry.tipe === 'masuk' ? jumlah : entry.tipe === 'keluar' || entry.tipe === 'transfer' ? -jumlah : 0;
};

/**
 * Saldo akun kas staf tidak diambil dari kiriman: saldo = saldo tersimpan (akun baru: 0) + mutasi baru
 * yang mereka tambahkan. Akun lama yang masih bersaldo tidak bisa dihapus staf; akun itu dikembalikan di akhir.
 */
const deriveCashBalances = (incoming: DocData, stored: DocData | null, added: DocData[]): DocData => {
  if (!Array.isArray(incoming.cashAccounts)) {
    return incoming;
  }
  const storedAccounts = Array.isArray(stored?.cashAccounts) ? (stored!.cashAccounts as DocData[]) : [];
  const storedSaldo = new Map(storedAccounts.map((acc) => [String(acc?.id ?? ''), Number(acc?.saldo) || 0]));
  const delta = new Map<string, number>();
  for (const entry of added) {
    const accountId = String(entry.accountId ?? '');
    delta.set(accountId, (delta.get(accountId) ?? 0) + mutationEffect(entry));
  }
  const seen = new Set<string>();
  const accounts: unknown[] = [];
  for (const acc of incoming.cashAccounts as unknown[]) {
    if (!acc || typeof acc !== 'object' || Array.isArray(acc)) {
      continue;
    }
    const id = String((acc as DocData).id ?? '');
    seen.add(id);
    if (!('saldo' in (acc as DocData)) && !delta.has(id)) {
      accounts.push(acc);
      continue;
    }
    accounts.push({ ...(acc as DocData), saldo: (storedSaldo.get(id) ?? 0) + (delta.get(id) ?? 0) });
  }
  for (const acc of storedAccounts) {
    const id = String(acc?.id ?? '');
    if (!seen.has(id) && (Number(acc?.saldo) || 0) !== 0) {
      accounts.push({ ...acc, saldo: (Number(acc.saldo) || 0) + (delta.get(id) ?? 0) });
    }
  }
  return { ...incoming, cashAccounts: accounts };
};

/**
 * Jaga satu daftar milik staf: entri baru diterima; entri lama hanya boleh diubah bila `canChange`
 * dan hanya boleh hilang bila `canRemove`. Entri lama yang tidak boleh hilang dikembalikan di akhir daftar.
 */
const guardRecords = (
  incoming: unknown,
  stored: unknown,
  canChange: (before: DocData, after: DocData) => boolean,
  canRemove: (before: DocData) => boolean,
): unknown => {
  if (!Array.isArray(incoming)) {
    return incoming;
  }
  const existing = Array.isArray(stored) ? (stored as DocData[]) : [];
  const byId = new Map(existing.map((entry) => [String(entry?.id ?? ''), entry]));
  const seen = new Set<string>();
  const result: unknown[] = [];
  for (const entry of incoming as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      result.push(entry);
      continue;
    }
    const id = String((entry as DocData).id ?? '');
    seen.add(id);
    const before = byId.get(id);
    result.push(before && !canChange(before, entry as DocData) ? before : entry);
  }
  for (const entry of existing) {
    if (!seen.has(String(entry?.id ?? '')) && !canRemove(entry)) {
      result.push(entry);
    }
  }
  return result;
};

/** Order staf: tidak bisa dihapus; membatalkan (dan mengubah order batal) hanya lewat persetujuan Owner. */
const guardOrders = (incoming: DocData, stored: DocData | null): DocData => ({
  ...incoming,
  orders: guardRecords(
    incoming.orders,
    stored?.orders,
    (before, after) => before.statusOrder !== 'batal' && after.statusOrder !== 'batal',
    () => false,
  ),
});

/** Gerakan stok staf hanya bertambah, kecuali baris penjualan yang disusun ulang saat order diedit. */
const guardStockMovements = (incoming: DocData, stored: DocData | null): DocData => ({
  ...incoming,
  stockMovements: guardRecords(
    incoming.stockMovements,
    stored?.stockMovements,
    (before) => before.tipe === 'jual',
    (before) => before.tipe === 'jual',
  ),
});

/** Data yang benar-benar disimpan, setelah aturan peran diterapkan pada kiriman user. */
export const applyWritePolicy = (id: WorkspaceDocId, incoming: DocData, stored: DocData | null, user: SessionUser): DocData => {
  if (id === 'audit_logs') {
    return appendAuditLogs(incoming, stored, user);
  }
  if (isOwner(user)) {
    return incoming;
  }
  const protectedFields = OWNER_ONLY_FIELDS[id] ?? [];
  const result =
    id === 'finance'
      ? appendCashMutations(incoming, stored)
      : id === 'orders'
        ? guardOrders(incoming, stored)
        : id === 'stock_movements'
          ? guardStockMovements(incoming, stored)
          : { ...incoming };
  for (const field of protectedFields) {
    if (stored && field in stored) {
      result[field] = stored[field];
    } else {
      delete result[field];
    }
  }
  return result;
};
