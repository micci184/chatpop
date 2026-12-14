-- POP Passport backup (PASS-03, docs/pop-passport-plan.md §5.2). Optional, opt-in only.
-- Nothing here links a Passport to a chat session, a match, a partner, an IP or a person's account.

CREATE TABLE passports (
  id             TEXT PRIMARY KEY,           -- random 128-bit id; never sent to any client
  display_name   TEXT,                       -- optional nickname (NicknameSchema), NULL when unset
  country_codes  TEXT NOT NULL DEFAULT '[]', -- JSON array of verified ISO 3166-1 codes, sorted, unique
  recovery_hash  TEXT NOT NULL UNIQUE,       -- SHA-256 of the recovery phrase
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,           -- last change of stamps or nickname
  last_active_at INTEGER NOT NULL            -- coarse: set on create, restore and credential renewal (retention)
) STRICT;
CREATE INDEX passports_last_active ON passports (last_active_at);

CREATE TABLE passport_sessions (
  token_hash  TEXT PRIMARY KEY,              -- SHA-256 of the sync token
  passport_id TEXT NOT NULL REFERENCES passports(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX passport_sessions_passport ON passport_sessions (passport_id, created_at);
CREATE INDEX passport_sessions_expires  ON passport_sessions (expires_at);

-- The number of stored Passports, kept by triggers so the global cap is checked without counting rows.
CREATE TABLE passport_count (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  n  INTEGER NOT NULL
) STRICT;
INSERT INTO passport_count (id, n) VALUES (1, 0);
CREATE TRIGGER passports_count_insert AFTER INSERT ON passports
BEGIN
  UPDATE passport_count SET n = n + 1 WHERE id = 1;
END;
CREATE TRIGGER passports_count_delete AFTER DELETE ON passports
BEGIN
  UPDATE passport_count SET n = n - 1 WHERE id = 1;
END;
