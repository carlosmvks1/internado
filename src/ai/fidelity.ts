import type { Piece } from "./schema";
import { normalized } from "./terms";

// No usar una certeza, hora o condición de otra oración de la misma nota.
export function localEvidence(source: string, p: Piece): string {
  const parts = source.split(/[;\n]|[.!?](?!\d)|,\s+(?=(?:ya |se )?(?:descart|confirm|probable|sospech|cama |C\d))/iu);
  const key = normalized(p.quote || p.text);
  const matches = parts.filter((x) => key && normalized(x).includes(key));
  if (matches.length === 1) return matches[0]!;
  return parts.length === 1 ? source : "";
}

export function condition(text: string) {
  // No perder la dirección de una desigualdad al normalizar.
  const phrase = text.match(/\b(?:si|cuando|seg[uú]n|salvo que|en caso de)\b[^;\n]*/iu)?.[0] ?? "";
  return normalized(
    phrase
      .replace(/>=|≥/g, " mayor o igual a ")
      .replace(/<=|≤/g, " menor o igual a ")
      .replace(/>/g, " mayor de ")
      .replace(/</g, " menor de "),
  );
}

export function lostSafeguard(source: string, p: Piece): string | null {
  if (p.kind !== "encargo" && p.kind !== "indicacion") return null;
  const original = normalized(source);
  const action = normalized(p.text);
  if (/\b(valorar|considerar|evaluar si|posible)\b/.test(original) && !/\b(valorar|considerar|evaluar si|posible)\b/.test(action))
    return "Se perdió el carácter tentativo";
  if (condition(source) !== condition(p.text) && (source || condition(p.text))) return "Revisá la condición";
  if (/\bmanana\b/.test(original) && !/\bmanana\b/.test(normalized(p.text + " " + (p.due_text ?? "")))) return "Falta el plazo de mañana";
  return null;
}

// Una sola pieza de una cama no da por interpretadas las demás camas de la nota.
export function missingBeds(text: string, pieces: Piece[]) {
  const beds = [...text.matchAll(/\b(?:cama\s*|C)(\d+[a-z]?)\b/gi)];
  if (beds.length < 2) return [];
  return beds.flatMap((m, index) => {
    const part = text.slice(m.index!, beds[index + 1]?.index ?? text.length).trim();
    const body = part.slice(m[0].length).trim();
    if (!body || /^(?:[,/]|y|e)$/i.test(body) || !/\b(?:retirar|quitar|solicitar|reclamar|pedir|tomar|avisar|llevar|repetir)\b/i.test(body))
      return [];
    const bed = m[1]!;
    const found = pieces.some(
      (p) =>
        p.kind === "encargo" &&
        (normalized(p.patient ?? "").replace(/^(cama *|c)/, "") === bed.toLowerCase() ||
          (p.quote && normalized(body).includes(normalized(p.quote)) && !/\d/.test(p.patient ?? ""))),
    );
    return found ? [] : [part];
  });
}
