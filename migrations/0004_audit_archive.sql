-- Entri jejak audit yang tergeser dari 1000 entri terbaru; disimpan permanen, hanya-tambah.
CREATE TABLE audit_archive (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  archived_at TEXT NOT NULL
);
