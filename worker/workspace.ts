import { requireOwner, requireUser } from './auth';
import { applyReadPolicy, applyWritePolicy } from './policy';
import { HttpError, json } from './http';
import { Env, SessionUser } from './types';
import { assertDocShape, assertNoMassDrop, keepMissingFields } from './validation';

export const WORKSPACE_DOC_IDS = ['orders', 'stock_movements', 'master', 'finance', 'operations', 'audit_logs'] as const;
export type WorkspaceDocId = (typeof WORKSPACE_DOC_IDS)[number];

const MAX_BODY_BYTES = 10_000_000;
/** Batas satu baris D1 ±2 MB; data disimpan terkompresi, jadi ini batas setelah kompresi. */
const MAX_STORED_BYTES = 1_900_000;
const COMPRESSED_PREFIX = 'gz:';
const TOO_LARGE = 'Data terlalu besar untuk disimpan. Hubungi pengembang.';

const pipeThrough = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** JSON → teks gzip+base64 berawalan "gz:" untuk disimpan di D1. */
const encodeDoc = async (json: string): Promise<string> =>
  COMPRESSED_PREFIX + toBase64(await pipeThrough(new TextEncoder().encode(json), new CompressionStream('gzip')));

/** Isi kolom data → objek; menerima data lama (JSON polos) maupun terkompresi. */
export const decodeDoc = async (stored: string): Promise<Record<string, unknown>> => {
  if (!stored.startsWith(COMPRESSED_PREFIX)) {
    return JSON.parse(stored);
  }
  const bytes = fromBase64(stored.slice(COMPRESSED_PREFIX.length));
  return JSON.parse(new TextDecoder().decode(await pipeThrough(bytes, new DecompressionStream('gzip'))));
};

const isWorkspaceDocId = (id: string): id is WorkspaceDocId =>
  (WORKSPACE_DOC_IDS as readonly string[]).includes(id);

interface DocRow {
  id: WorkspaceDocId;
  data: string;
  version: number;
  updated_at: string;
}

const readAll = async (env: Env, user: SessionUser): Promise<Response> => {
  const { results } = await env.DB.prepare('SELECT id, data, version, updated_at FROM workspace_docs').all<DocRow>();
  const docs: Record<string, { data: unknown; version: number; updatedAt: string }> = {};
  for (const row of results) {
    docs[row.id] = { data: applyReadPolicy(row.id, await decodeDoc(row.data), user), version: row.version, updatedAt: row.updated_at };
  }
  return json({ docs });
};

const readVersions = async (env: Env): Promise<Response> => {
  const { results } = await env.DB.prepare('SELECT id, version FROM workspace_docs').all<Pick<DocRow, 'id' | 'version'>>();
  const versions: Record<string, number> = {};
  for (const row of results) {
    versions[row.id] = row.version;
  }
  return json({ versions });
};

/** Riwayat disimpan 30 hari, paling sedikit 20 dan paling banyak 200 versi per dokumen. */
const HISTORY_DAYS = 30;
const HISTORY_MIN_KEEP = 20;
const HISTORY_MAX_KEEP = 200;

interface StoredRow {
  data: string;
  version: number;
  updated_at: string;
  updated_by: string | null;
}

const readStored = (env: Env, id: WorkspaceDocId): Promise<StoredRow | null> =>
  env.DB.prepare('SELECT data, version, updated_at, updated_by FROM workspace_docs WHERE id = ?').bind(id).first<StoredRow>();

/** Salin versi yang baru saja ditimpa ke riwayat, lalu pangkas riwayat lama. */
const archive = async (env: Env, id: WorkspaceDocId, previous: StoredRow): Promise<void> => {
  const cutoff = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO workspace_history (doc_id, version, data, updated_at, updated_by, archived_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(id, previous.version, previous.data, previous.updated_at, previous.updated_by, new Date().toISOString()),
    env.DB.prepare(
      `DELETE FROM workspace_history WHERE doc_id = ?1 AND (
         version NOT IN (SELECT version FROM workspace_history WHERE doc_id = ?1 ORDER BY version DESC LIMIT ?2)
         OR (archived_at < ?3 AND version NOT IN (SELECT version FROM workspace_history WHERE doc_id = ?1 ORDER BY version DESC LIMIT ?4))
       )`,
    ).bind(id, HISTORY_MAX_KEEP, cutoff, HISTORY_MIN_KEEP),
  ]);
};

/**
 * Tulis dokumen bila versinya masih `expectedVersion` (0 = belum ada); versi lama masuk riwayat.
 * Mengembalikan null bila orang lain sudah menyimpan lebih dulu.
 */
const writeDoc = async (
  env: Env,
  id: WorkspaceDocId,
  payload: string,
  email: string,
  expectedVersion: number,
  previous: StoredRow | null,
): Promise<{ version: number; updatedAt: string } | null> => {
  const updatedAt = new Date().toISOString();
  const row = expectedVersion === 0
    ? await env.DB.prepare(
      `INSERT INTO workspace_docs (id, data, version, updated_at, updated_by) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(id) DO NOTHING RETURNING version`,
    ).bind(id, payload, updatedAt, email).first<{ version: number }>()
    : await env.DB.prepare(
      `UPDATE workspace_docs SET data = ?, version = version + 1, updated_at = ?, updated_by = ?
       WHERE id = ? AND version = ? RETURNING version`,
    ).bind(payload, updatedAt, email, id, expectedVersion).first<{ version: number }>();
  if (!row) {
    return null;
  }
  if (previous && previous.version === expectedVersion) {
    await archive(env, id, previous);
  }
  return { version: row.version, updatedAt };
};

const conflict = async (env: Env, id: WorkspaceDocId): Promise<Response> => {
  // Orang lain sudah menyimpan lebih dulu: klien harus ambil, gabungkan, lalu simpan ulang.
  const current = await env.DB.prepare('SELECT version FROM workspace_docs WHERE id = ?').bind(id).first<{ version: number }>();
  return json({ error: 'Data sudah diubah pengguna lain. Memuat ulang lalu menyimpan lagi.', version: current?.version ?? 0 }, 409);
};

const saveDoc = async (req: Request, env: Env, id: WorkspaceDocId, user: SessionUser): Promise<Response> => {
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    throw new HttpError(413, TOO_LARGE);
  }

  let data: unknown;
  let baseVersion: unknown;
  try {
    ({ data, baseVersion } = JSON.parse(raw) as { data?: unknown; baseVersion?: unknown });
  } catch {
    throw new HttpError(400, 'Data yang dikirim tidak valid.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Data yang dikirim tidak valid.');
  }
  if (baseVersion !== undefined && (!Number.isInteger(baseVersion) || (baseVersion as number) < 0)) {
    throw new HttpError(400, 'Data yang dikirim tidak valid.');
  }
  assertDocShape(id, data as Record<string, unknown>);

  const previous = await readStored(env, id);
  const stored = previous ? await decodeDoc(previous.data) : null;
  const incoming = keepMissingFields(id, data as Record<string, unknown>, stored);
  // Kiriman yang membuang banyak data tetap ditolak, walau aturan peran akan mengembalikannya: itu tanda data lokal rusak.
  assertNoMassDrop(id, incoming, stored);
  const next = applyWritePolicy(id, incoming, stored, user);
  assertNoMassDrop(id, next, stored);

  const payload = await encodeDoc(JSON.stringify(next));
  if (payload.length > MAX_STORED_BYTES) {
    throw new HttpError(413, TOO_LARGE);
  }
  // Tanpa versi dasar (skrip impor): timpa versi yang baru dibaca.
  const expectedVersion = baseVersion === undefined ? previous?.version ?? 0 : (baseVersion as number);
  const saved = await writeDoc(env, id, payload, user.email, expectedVersion, previous);
  if (saved && id === 'audit_logs') {
    await archiveOverflowAuditLogs(env, stored, next);
  }
  return saved ? json(saved) : conflict(env, id);
};

/** Entri jejak audit yang tergeser dari batas penyimpanan dipindah ke arsip permanen, bukan dibuang. */
const archiveOverflowAuditLogs = async (env: Env, stored: Record<string, unknown> | null, next: Record<string, unknown>): Promise<void> => {
  const kept = new Set((next.auditLogs as { id?: unknown }[]).map((entry) => String(entry.id ?? '')));
  const dropped = (Array.isArray(stored?.auditLogs) ? (stored!.auditLogs as { id?: unknown }[]) : [])
    .filter((entry) => entry && !kept.has(String(entry.id ?? '')));
  if (dropped.length === 0) {
    return;
  }
  const archivedAt = new Date().toISOString();
  await env.DB.batch(dropped.map((entry) =>
    env.DB.prepare('INSERT OR IGNORE INTO audit_archive (id, data, archived_at) VALUES (?, ?, ?)')
      .bind(String(entry.id ?? `tanpa-id-${crypto.randomUUID()}`), JSON.stringify(entry), archivedAt)));
};

const listHistory = async (env: Env, id: WorkspaceDocId): Promise<Response> => {
  const { results } = await env.DB.prepare(
    'SELECT version, updated_at, updated_by, archived_at FROM workspace_history WHERE doc_id = ? ORDER BY version DESC',
  ).bind(id).all<{ version: number; updated_at: string; updated_by: string | null; archived_at: string }>();
  return json({
    versions: results.map((row) => ({ version: row.version, updatedAt: row.updated_at, updatedBy: row.updated_by, archivedAt: row.archived_at })),
  });
};

/** Owner: jadikan versi lama sebagai versi terbaru; versi yang sedang berlaku ikut masuk riwayat. */
const restoreVersion = async (env: Env, id: WorkspaceDocId, version: number, owner: SessionUser): Promise<Response> => {
  const archived = await env.DB.prepare('SELECT data FROM workspace_history WHERE doc_id = ? AND version = ?')
    .bind(id, version).first<{ data: string }>();
  if (!archived) {
    throw new HttpError(404, 'Versi tersebut tidak ada di riwayat.');
  }
  const previous = await readStored(env, id);
  const saved = await writeDoc(env, id, archived.data, owner.email, previous?.version ?? 0, previous);
  return saved ? json(saved) : conflict(env, id);
};

/** Tangani /api/workspace*; kembalikan null bila jalur bukan milik modul ini. */
export const handleWorkspace = async (req: Request, env: Env, path: string): Promise<Response | null> => {
  if (path !== '/api/workspace' && !path.startsWith('/api/workspace/')) {
    return null;
  }
  const user = await requireUser(req, env);

  if (req.method === 'GET' && path === '/api/workspace') {
    return readAll(env, user);
  }
  if (req.method === 'GET' && path === '/api/workspace/versions') {
    return readVersions(env);
  }
  const history = /^\/api\/workspace\/history\/([a-z_]+)(?:\/(\d+)\/restore)?$/.exec(path);
  if (history && isWorkspaceDocId(history[1])) {
    const owner = await requireOwner(req, env);
    if (req.method === 'GET' && !history[2]) {
      return listHistory(env, history[1]);
    }
    if (req.method === 'POST' && history[2]) {
      return restoreVersion(env, history[1], Number(history[2]), owner);
    }
  }
  const id = path.slice('/api/workspace/'.length);
  if (req.method === 'PUT' && isWorkspaceDocId(id)) {
    return saveDoc(req, env, id, user);
  }
  return null;
};
