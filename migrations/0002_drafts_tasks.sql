-- Ronda MD · v0.2 · borradores, tareas y edición

-- Un procesamiento (/procesar). Solo uno activo por chat.
CREATE TABLE batches (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id           INTEGER NOT NULL,
  status            TEXT    NOT NULL
                    CHECK (status IN ('queued', 'interpreting', 'draft', 'finished', 'failed')),
  created_at        TEXT    NOT NULL,
  updated_at        TEXT    NOT NULL,
  model             TEXT,
  error             TEXT,
  alerts            TEXT    NOT NULL DEFAULT '[]', -- alertas generales (JSON)
  no_action         TEXT    NOT NULL DEFAULT '[]', -- notas sin tareas (JSON)
  header_message_id INTEGER
);
CREATE UNIQUE INDEX batches_one_active ON batches (chat_id)
  WHERE status IN ('queued', 'interpreting', 'draft');

-- Nota reservada por un procesamiento. NULL = disponible en la bandeja.
ALTER TABLE notes ADD COLUMN batch_id INTEGER REFERENCES batches (id);
CREATE INDEX notes_batch ON notes (batch_id);

-- Tareas propuestas por la IA, pendientes de decisión.
CREATE TABLE draft_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id     INTEGER NOT NULL REFERENCES batches (id),
  n            INTEGER NOT NULL,
  patient      TEXT,
  category     TEXT    NOT NULL,
  action       TEXT    NOT NULL,
  status       TEXT    NOT NULL CHECK (status IN ('pendiente', 'en_espera', 'hecha')),
  priority     TEXT    NOT NULL CHECK (priority IN ('P0', 'P1', 'P2', 'P3', 'P4')),
  due_time     TEXT,
  due_kind     TEXT,
  due_text     TEXT,
  depends_on_n INTEGER,
  doubt        TEXT,
  alerts       TEXT    NOT NULL DEFAULT '[]',
  decision     TEXT    NOT NULL DEFAULT 'pending'
               CHECK (decision IN ('pending', 'confirmed', 'discarded')),
  decided_at   TEXT,
  message_id   INTEGER,
  UNIQUE (batch_id, n)
);

CREATE TABLE draft_item_notes (
  item_id INTEGER NOT NULL REFERENCES draft_items (id),
  note_id INTEGER NOT NULL REFERENCES notes (id),
  PRIMARY KEY (item_id, note_id)
);

-- Lista de trabajo confirmada.
CREATE TABLE tasks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id        INTEGER NOT NULL,
  source_item_id INTEGER UNIQUE REFERENCES draft_items (id), -- evita duplicar confirmaciones
  patient        TEXT,
  category       TEXT    NOT NULL,
  action         TEXT    NOT NULL,
  status         TEXT    NOT NULL CHECK (status IN ('pendiente', 'en_espera', 'hecha')),
  priority       TEXT    NOT NULL CHECK (priority IN ('P0', 'P1', 'P2', 'P3', 'P4')),
  due_time       TEXT,
  due_kind       TEXT,
  due_text       TEXT,
  depends_on     INTEGER REFERENCES tasks (id),
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL,
  completed_at   TEXT
);
CREATE INDEX tasks_by_status ON tasks (chat_id, status);

-- Vínculo permanente tarea ↔ notas originales.
CREATE TABLE task_notes (
  task_id INTEGER NOT NULL REFERENCES tasks (id),
  note_id INTEGER NOT NULL REFERENCES notes (id),
  PRIMARY KEY (task_id, note_id)
);

-- Historial de cambios de cada tarea.
CREATE TABLE task_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id   INTEGER NOT NULL REFERENCES tasks (id),
  at        TEXT    NOT NULL,
  field     TEXT    NOT NULL,
  old_value TEXT,
  new_value TEXT
);

-- Mensajes del bot que esperan una respuesta para editar un campo.
CREATE TABLE input_prompts (
  chat_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  target     TEXT    NOT NULL CHECK (target IN ('item', 'task')),
  target_id  INTEGER NOT NULL,
  field      TEXT    NOT NULL CHECK (field IN ('action', 'patient', 'due')),
  created_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);
