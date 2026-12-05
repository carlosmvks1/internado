-- Borrador en un solo mensaje: cada propuesta pendiente se marca para guardar (in),
-- quitar (out) o revisar (review: tiene dudas o alertas y no se guarda sin tocarla).
ALTER TABLE draft_items ADD COLUMN mark TEXT NOT NULL DEFAULT 'in'
  CHECK (mark IN ('in', 'out', 'review'));
