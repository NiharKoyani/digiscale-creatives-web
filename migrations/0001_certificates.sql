CREATE TABLE IF NOT EXISTS certificate_sequences (
  sequence_key TEXT PRIMARY KEY,
  last_serial INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('intern', 'employee')),
  initials TEXT NOT NULL,
  full_name TEXT NOT NULL,
  position TEXT NOT NULL,
  grade TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  description TEXT,
  photo_key TEXT,
  pdf_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS certificates_created_at_idx ON certificates(created_at DESC);
