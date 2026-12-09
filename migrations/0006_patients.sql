-- v0.5 · Ficha del paciente (docs/v0.5-expediente.md §2). Solo agrega.
-- Anonimizado: no hay columnas para nombre, número de historia, identidad, fecha de nacimiento,
-- teléfono ni dirección.

CREATE TABLE patients (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id       INTEGER NOT NULL,
  alias         TEXT    NOT NULL, -- como se anota en el pase: "5", "C12", "A"
  service       TEXT,             -- servicio: "Pediatría"
  ward          TEXT,             -- sala: "Nutrición"
  bed           TEXT,             -- cama
  sex           TEXT    CHECK (sex IN ('M', 'F')),
  age           TEXT,             -- tal como se escribió: "4 meses", "1 año"
  weight        TEXT,             -- "10 kg"
  bsa           TEXT,             -- superficie corporal, solo si se anotó (no se calcula)
  admitted_on   TEXT,             -- fecha de ingreso tal como se escribió
  diagnoses     TEXT,             -- un diagnóstico por línea, en orden
  background    TEXT,             -- antecedentes
  status        TEXT    NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'egresado')),
  discharged_at TEXT,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL
);
-- Un alias identifica a un solo paciente activo (sin distinguir mayúsculas).
CREATE UNIQUE INDEX patients_active_alias ON patients (chat_id, alias COLLATE NOCASE) WHERE status = 'activo';

-- Historial de cambios de la ficha.
CREATE TABLE patient_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients (id),
  at         TEXT    NOT NULL,
  field      TEXT    NOT NULL,
  old_value  TEXT,
  new_value  TEXT
);

-- Pedidos de dato de la ficha ("respondé a este mensaje con la edad").
CREATE TABLE patient_prompts (
  chat_id    INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients (id),
  field      TEXT    NOT NULL,
  view_id    INTEGER,          -- mensaje de la ficha que se actualiza al responder
  created_at TEXT    NOT NULL,
  PRIMARY KEY (chat_id, message_id)
);
