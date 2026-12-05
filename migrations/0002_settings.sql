-- Owner-editable settings (e.g. key 'pricing' holds the pricing rules as JSON).
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
