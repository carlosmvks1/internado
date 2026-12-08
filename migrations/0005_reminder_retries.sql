-- v0.4.1 · Reintentos y avisos fallidos.
-- original_fire_at: hora para la que estaba programado el aviso antes de reintentar (para medir el atraso real).
-- last_error: último error de envío. reported_at: cuándo se avisó al usuario de que este aviso falló.
ALTER TABLE reminders ADD COLUMN original_fire_at TEXT;
ALTER TABLE reminders ADD COLUMN last_error TEXT;
ALTER TABLE reminders ADD COLUMN reported_at TEXT;

-- Un aviso de plazo que falló ya no bloquea reprogramarlo (solo se hace al reabrir la tarea).
DROP INDEX reminders_once;
CREATE UNIQUE INDEX reminders_once ON reminders (task_id, kind, anchor)
  WHERE kind IN ('due', 'overdue') AND status IN ('scheduled', 'sending', 'sent');

CREATE INDEX reminders_unreported ON reminders (status, reported_at);
