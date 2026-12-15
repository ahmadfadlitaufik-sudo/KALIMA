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
  return { ...incoming, cashMutations: result };
};

/** Data yang benar-benar disimpan, setelah aturan peran diterapkan pada kiriman user. */
export const applyWritePolicy = (id: WorkspaceDocId, incoming: DocData, stored: DocData | null, user: SessionUser): DocData => {
  if (id === 'audit_logs') {
    return appendAuditLogs(incoming, stored, user);
  }
  if (isOwner(user)) {
    return incoming;
  }
  const protectedFields = OWNER_ONLY_FIELDS[id] ?? [];
  const result = id === 'finance' ? appendCashMutations(incoming, stored) : { ...incoming };
  for (const field of protectedFields) {
    if (stored && field in stored) {
      result[field] = stored[field];
    } else {
      delete result[field];
    }
  }
  return result;
};
