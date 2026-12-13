import type { WorkspaceDocId } from './workspace';
import { HttpError } from './http';

type DocData = Record<string, unknown>;

/** Daftar yang dikenal per dokumen. `text` = daftar teks, selain itu daftar objek. */
const LIST_FIELDS: Record<WorkspaceDocId, Record<string, 'records' | 'text'>> = {
  orders: { orders: 'records' },
  stock_movements: { stockMovements: 'records' },
  master: { series: 'records', skus: 'records', bomItems: 'records', customers: 'records', resellers: 'records' },
  finance: {
    biayaOperasional: 'records',
    cashAccounts: 'records',
    cashMutations: 'records',
    bankReconciliations: 'records',
    journalEntries: 'records',
    fixedAssets: 'records',
    customOpexCategories: 'text',
  },
  operations: { suratTitip: 'records', laporanTitipLaku: 'records', stockOpnameSessions: 'records', vendors: 'records', purchaseOrders: 'records' },
  audit_logs: { auditLogs: 'records' },
};

/** Objek (bukan daftar) yang dikenal per dokumen. */
const OBJECT_FIELDS: Partial<Record<WorkspaceDocId, string[]>> = {
  finance: ['balanceSheetConfig'],
};

/** Daftar sebesar ini atau lebih tidak boleh menyusut lebih dari separuh dalam satu simpanan. */
const MASS_DROP_MIN_SIZE = 10;

const isRecord = (value: unknown): value is DocData => !!value && typeof value === 'object' && !Array.isArray(value);

/** Field yang dikenal tapi tidak dikirim dipertahankan dari data tersimpan, agar tidak hilang diam-diam. */
export const keepMissingFields = (id: WorkspaceDocId, incoming: DocData, stored: DocData | null): DocData => {
  if (!stored) {
    return incoming;
  }
  const result = { ...incoming };
  for (const field of [...Object.keys(LIST_FIELDS[id]), ...(OBJECT_FIELDS[id] ?? [])]) {
    if (!(field in result) && field in stored) {
      result[field] = stored[field];
    }
  }
  return result;
};

/** Tolak (400) bila bentuk data tidak sesuai: daftar harus daftar, isinya objek atau teks. */
export const assertDocShape = (id: WorkspaceDocId, data: DocData): void => {
  for (const [field, kind] of Object.entries(LIST_FIELDS[id])) {
    if (!(field in data)) {
      continue;
    }
    const value = data[field];
    const valid = Array.isArray(value) && value.every((entry) => (kind === 'text' ? typeof entry === 'string' : isRecord(entry)));
    if (!valid) {
      throw new HttpError(400, `Data "${field}" tidak valid dan tidak disimpan.`);
    }
  }
  for (const field of OBJECT_FIELDS[id] ?? []) {
    if (field in data && !isRecord(data[field])) {
      throw new HttpError(400, `Data "${field}" tidak valid dan tidak disimpan.`);
    }
  }
};

/**
 * Tolak (422) simpanan yang membuang lebih dari separuh isi daftar besar sekaligus;
 * biasanya tanda data lokal rusak atau kosong, bukan penghapusan yang disengaja.
 * Jejak audit dikecualikan karena server sudah menjaganya hanya bertambah.
 */
export const assertNoMassDrop = (id: WorkspaceDocId, data: DocData, stored: DocData | null): void => {
  if (!stored || id === 'audit_logs') {
    return;
  }
  for (const field of Object.keys(LIST_FIELDS[id])) {
    const before = Array.isArray(stored[field]) ? (stored[field] as unknown[]).length : 0;
    const after = Array.isArray(data[field]) ? (data[field] as unknown[]).length : 0;
    if (before >= MASS_DROP_MIN_SIZE && after * 2 < before) {
      throw new HttpError(
        422,
        `Penyimpanan ditolak: data "${field}" berkurang dari ${before} menjadi ${after}. Muat ulang halaman lalu coba lagi; hubungi Owner bila memang ingin menghapus sebanyak ini.`,
      );
    }
  }
};
