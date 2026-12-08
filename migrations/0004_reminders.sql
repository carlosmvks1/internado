-- v0.4 · Gestión temporal. Solo agrega: las tareas existentes quedan con due_at NULL (sin avisos).
-- Plazo, recordatorio y seguimiento son conceptos separados; ver docs/v0.4-gestion-temporal.md.

ALTER TABLE tasks       ADD COLUMN due_at TEXT; -- instante UTC ISO; NULL = sin plazo con hora
ALTER TABLE draft_items ADD COLUMN due_at TEXT; -- resuelto al armar el borrador; se ve antes de confirmar

CREATE TABLE reminders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     INTEGER NOT NULL REFERENCES tasks (id),
  chat_id     INTEGER NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('due', 'overdue', 'followup', 'snooze')),
  anchor      TEXT    NOT NULL, -- due/overdue: due_at · followup: hora elegida · snooze: "<kind>:<anchor>" de origen
  fire_at     TEXT    NOT NULL, -- cuándo enviarlo (UTC ISO)
  status      TEXT    NOT NULL DEFAULT 'scheduled'
              CHECK (status IN ('scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  claimed_at  TEXT,
  sent_at     TEXT,
  message_id  INTEGER,
  created_at  TEXT    NOT NULL
);
-- Como mucho un aviso activo por tarea y tipo.
CREATE UNIQUE INDEX reminders_one_active ON reminders (task_id, kind)
  WHERE status IN ('scheduled', 'sending');
-- Un mismo plazo no se avisa dos veces (aunque la tarea se reabra).
CREATE UNIQUE INDEX reminders_once ON reminders (task_id, kind, anchor)
  WHERE kind IN ('due', 'overdue') AND status <> 'cancelled';
CREATE INDEX reminders_due ON reminders (status, fire_at);
