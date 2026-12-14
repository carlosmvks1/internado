-- Reconstruida desde el esquema desplegado en D1 (aplicada 2026-11-30).
CREATE TABLE shifts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  opened_at  TEXT    NOT NULL,
  closed_at  TEXT
);
CREATE UNIQUE INDEX shifts_one_open ON shifts (chat_id) WHERE closed_at IS NULL;

CREATE TABLE notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id     INTEGER NOT NULL,
  message_id  INTEGER NOT NULL,
  shift_id    INTEGER REFERENCES shifts (id),
  text        TEXT    NOT NULL,
  sent_at     TEXT    NOT NULL, -- hora que informa Telegram
  received_at TEXT    NOT NULL, -- hora en que el bot la guardó
  edited_at   TEXT,
  status      TEXT    NOT NULL DEFAULT 'inbox'
              CHECK (status IN ('inbox', 'processed', 'discarded')),
  UNIQUE (chat_id, message_id)  -- deduplicación ante reintentos de Telegram
);
CREATE INDEX notes_inbox ON notes (chat_id, status, sent_at);
