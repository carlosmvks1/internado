-- v0.5 · Pacientes, ingresos (episodios) y camas (docs/v0.5-expediente.md §2).
-- Solo agrega: ninguna tabla existente pierde datos y las tareas guardadas quedan sin vincular
-- (episode_id NULL) hasta que el usuario las asigne con /vincular. Nada se borra automáticamente.

-- Paciente: identidad estable. El alias (siglas) se muestra, pero NO identifica: puede repetirse.
CREATE TABLE patients (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  alias      TEXT    NOT NULL,   -- siglas o alias que elige el usuario ("ABC")
  sex        TEXT    CHECK (sex IN ('M', 'F')),
  background TEXT,               -- antecedentes
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);
CREATE INDEX patients_alias ON patients (chat_id, alias COLLATE NOCASE);

-- Ingreso (episodio de hospitalización). Las notas, resultados, indicaciones y pendientes
-- pertenecen a un ingreso; un reingreso abre otro y no se mezclan.
CREATE TABLE episodes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id       INTEGER NOT NULL,
  patient_id    INTEGER NOT NULL REFERENCES patients (id),
  status        TEXT    NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'egresado')),
  bed           TEXT,            -- cama actual; tras el egreso queda como "última cama"
  service       TEXT,
  ward          TEXT,            -- sala
  age           TEXT,            -- tal como se escribió: "4 meses"
  weight        TEXT,
  bsa           TEXT,            -- superficie corporal, solo si se anotó
  admitted_on   TEXT,            -- fecha de ingreso escrita por el usuario
  diagnoses     TEXT,            -- uno por línea, en orden
  opened_at     TEXT    NOT NULL, -- cuándo se abrió en Ronda MD
  discharged_at TEXT,
  updated_at    TEXT    NOT NULL
);
-- Un paciente tiene como mucho un ingreso activo.
CREATE UNIQUE INDEX episodes_one_active ON episodes (patient_id) WHERE status = 'activo';
-- Una cama la ocupa como mucho un ingreso activo.
CREATE UNIQUE INDEX episodes_bed_taken ON episodes (chat_id, bed COLLATE NOCASE)
  WHERE status = 'activo' AND bed IS NOT NULL;

-- Historial de ocupación de camas: quién estaba en cada cama y cuándo.
-- Sirve para saber a quién se refería «5» en una nota escrita a cierta hora.
CREATE TABLE bed_assignments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  episode_id INTEGER NOT NULL REFERENCES episodes (id),
  bed        TEXT    NOT NULL,
  from_at    TEXT    NOT NULL,
  to_at      TEXT              -- NULL = la ocupa ahora
);
CREATE INDEX bed_assignments_bed ON bed_assignments (chat_id, bed COLLATE NOCASE, from_at);
CREATE UNIQUE INDEX bed_assignments_one_open ON bed_assignments (episode_id) WHERE to_at IS NULL;

-- Historial de cambios del paciente y del ingreso (ficha, cama, egreso, corrección, reingreso).
CREATE TABLE record_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients (id),
  episode_id INTEGER REFERENCES episodes (id),
  at         TEXT    NOT NULL,
  field      TEXT    NOT NULL,
  old_value  TEXT,
  new_value  TEXT
);
CREATE INDEX record_events_episode ON record_events (episode_id, at);

-- Piezas clínicas de un ingreso (docs/v0.5-expediente.md §5). Los encargos son tareas (tasks).
-- Cada pieza conserva la frase original (quote), la fecha del dato, la fuente y sus notas (entry_notes).
CREATE TABLE entries (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id        INTEGER NOT NULL,
  episode_id     INTEGER NOT NULL REFERENCES episodes (id),
  kind           TEXT    NOT NULL CHECK (kind IN ('clinico', 'impresion', 'motivo', 'indicacion', 'resultado')),
  certainty      TEXT    CHECK (certainty IN ('sospecha', 'probable', 'confirmada', 'descartada')), -- solo impresión
  source         TEXT    NOT NULL CHECK (source IN ('pase', 'expediente', 'resultado', 'propio')),
  text           TEXT    NOT NULL, -- redacción breve (editable antes de confirmar)
  quote          TEXT,             -- frase exacta de la nota
  subject        TEXT,             -- estudio o indicación al que se refiere ("ecocardiograma")
  observed_at    TEXT    NOT NULL, -- fecha y hora del dato (la de la nota)
  source_item_id INTEGER UNIQUE REFERENCES draft_items (id), -- propuesta de /procesar que la originó
  created_at     TEXT    NOT NULL
);
CREATE INDEX entries_episode ON entries (episode_id, observed_at);

CREATE TABLE entry_notes (
  entry_id INTEGER NOT NULL REFERENCES entries (id),
  note_id  INTEGER NOT NULL REFERENCES notes (id),
  PRIMARY KEY (entry_id, note_id)
);

-- Propuestas de /procesar: además de encargos, piezas de los otros tipos.
ALTER TABLE draft_items ADD COLUMN kind      TEXT NOT NULL DEFAULT 'encargo'
  CHECK (kind IN ('clinico', 'impresion', 'motivo', 'indicacion', 'resultado', 'encargo'));
ALTER TABLE draft_items ADD COLUMN certainty TEXT CHECK (certainty IN ('sospecha', 'probable', 'confirmada', 'descartada'));
ALTER TABLE draft_items ADD COLUMN quote     TEXT;
ALTER TABLE draft_items ADD COLUMN subject   TEXT;
ALTER TABLE draft_items ADD COLUMN source    TEXT NOT NULL DEFAULT 'pase';
ALTER TABLE draft_items ADD COLUMN related   TEXT NOT NULL DEFAULT '[]'; -- n de piezas relacionadas (JSON)

-- Vínculos al ingreso. NULL = sin vincular (p. ej. tareas guardadas antes de v0.5).
ALTER TABLE notes       ADD COLUMN episode_id INTEGER REFERENCES episodes (id);
ALTER TABLE draft_items ADD COLUMN episode_id INTEGER REFERENCES episodes (id);
ALTER TABLE tasks       ADD COLUMN episode_id INTEGER REFERENCES episodes (id);
CREATE INDEX tasks_episode ON tasks (episode_id, status);

-- Pedidos de dato de la ficha ("respondé a este mensaje con la edad").
CREATE TABLE patient_prompts (
  chat_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  episode_id INTEGER NOT NULL REFERENCES episodes (id),
  field      TEXT    NOT NULL,
  view_id    INTEGER,          -- mensaje de la ficha que se actualiza al responder
  created_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);
