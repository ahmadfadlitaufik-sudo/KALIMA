-- Salinan versi lama setiap dokumen workspace, agar simpanan yang salah bisa dipulihkan.
CREATE TABLE workspace_history (
  doc_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  archived_at TEXT NOT NULL,
  PRIMARY KEY (doc_id, version)
);
CREATE INDEX idx_workspace_history_archived ON workspace_history (doc_id, archived_at);
