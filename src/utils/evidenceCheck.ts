// Control de evidencia y alertas de revisión humana.
//
// Un auditor humano no marca un error sin poder señalar dónde está en el chat.
// Acá se verifica, sin IA, que la cita que la IA da como evidencia exista de verdad
// en la conversación (la IA a veces "recuerda" frases que nadie escribió), y se arma
// la lista de puntos que conviene que mire una persona antes de cerrar la auditoría.
//
// No cambia puntajes ni estados: las reglas oficiales (officialRules.ts) siguen siendo
// lo único que define el resultado. Esto solo marca qué revisar y por qué.
import { AUDIT_CRITERIA } from './learningFeedback';
import type { CalibrationReport } from '../learning/calibration';

export type EvidenceState = 'verificada' | 'omision' | 'no_encontrada' | 'sin_evidencia' | 'no_aplica';

export interface CriterionEvidence {
  key: string;
  label: string;
  status: string;
  evidencia: string;
  confianza: 'alta' | 'media' | 'baja' | null;
  estado: EvidenceState;
}

export interface ReviewReason {
  criterio: string;
  label: string;
  motivo: string;
  prioridad: 'alta' | 'media';
}

export interface HumanReviewFlags {
  requerida: boolean;
  motivos: ReviewReason[];
  evidencia: CriterionEvidence[];
  /** Errores de la IA que se bajaron a advertencia por el perfil de Calidad (src/learning/humanProfile.ts). */
  ajustes?: { criterio: string; label: string; antes: string; motivo: string }[];
}

const normalize = (s: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\[(dni|tel|email|cuit|cbu|tarjeta|dom)[^\]]*\]/g, ' marcadorpii ')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const OMISSION_RE = /^\s*(omisi[oó]n|omiti[oó]|no (lo )?(menciona|mencion[oó]|inform[oó]|dijo|ofreci[oó]|realiz[oó]|salud[oó]|verific[oó]|registr[oó]|figura|aparece|hay)|falta|sin )/i;

/** Parte la evidencia en citas (entre comillas o separadas por "..."). */
export function splitQuotes(evidencia: string): string[] {
  const quoted = Array.from(String(evidencia).matchAll(/["“”«»]([^"“”«»]{6,})["“”«»]/g)).map((m) => m[1]);
  const parts = quoted.length > 0 ? quoted : String(evidencia).split(/\.\.\.|…|\s\|\s/);
  return parts.map((p) => p.trim()).filter((p) => normalize(p).split(' ').filter(Boolean).length >= 3);
}

/**
 * ¿La cita aparece en el chat? Primero literal (normalizada: sin tildes, mayúsculas
 * ni puntuación). Si no, se acepta una cita casi literal: al menos el 80 % de sus
 * palabras, en orden y dentro de una ventana del mismo largo aproximado.
 */
export function quoteAppearsIn(transcript: string, quote: string): boolean {
  const t = normalize(transcript);
  const q = normalize(quote);
  if (!q) return false;
  if (t.includes(q)) return true;
  const qw = q.split(' ');
  const tw = t.split(' ');
  if (qw.length < 3) return false;
  const win = Math.ceil(qw.length * 1.5) + 2;
  for (let i = 0; i < tw.length; i++) {
    if (tw[i] !== qw[0] && tw[i] !== qw[1]) continue;
    let qi = 0;
    for (let j = i; j < Math.min(tw.length, i + win) && qi < qw.length; j++) {
      if (tw[j] === qw[qi]) qi++;
      else if (qi + 1 < qw.length && tw[j] === qw[qi + 1]) qi += 2;
    }
    if (qi / qw.length >= 0.8) return true;
  }
  return false;
}

export function classifyEvidence(transcript: string, evidencia: string): EvidenceState {
  const e = String(evidencia || '').trim();
  if (!e) return 'sin_evidencia';
  if (OMISSION_RE.test(e)) return 'omision';
  const quoted = /["“”«»]/.test(e);
  const quotes = splitQuotes(e);
  if (quotes.length === 0) return 'sin_evidencia';
  // Sin comillas es una descripción, no una cita: si coincide con el chat cuenta,
  // si no, se trata como "sin evidencia" (no se acusa a la IA de inventar).
  if (!quoted) return quotes.some((q) => quoteAppearsIn(transcript, q)) ? 'verificada' : 'sin_evidencia';
  const found = quotes.filter((q) => quoteAppearsIn(transcript, q)).length;
  return found * 2 >= quotes.length ? 'verificada' : 'no_encontrada';
}

const get = (audit: any, key: string) => {
  const [block, item] = key.split('.');
  return audit?.[block]?.[item];
};

const isError = (key: string, status: string) =>
  key === 'errorNoCritico.sla' ? Boolean(status) && status !== 'Correcto' : status === 'Incorrecto';

// La observación dice que algo faltó, pero el estado quedó "Correcto" sin advertencia.
const SAYS_FAILURE_RE = /\b(no (salud[oó]|inform[oó]|ofreci[oó]|verific[oó]|registr[oó]|resumi[oó]|se despidi[oó]|aclar[oó])|omiti[oó]|incumpli[oó]|fall[oó] en)(?![a-záéíóúñ])/i;
// La observación dice que estuvo bien, pero el estado es "Incorrecto".
const SAYS_OK_RE = /\b(correctamente|cumple con|cumpli[oó] con|sin observaciones|adecuadamente|de forma correcta)(?![a-záéíóúñ])/i;
// Criterios que se redactan en negativo ("no maltrató", "no incitó"): ahí un "no ..." es lo esperable.
const NEGATIVE_CRITERIA = new Set(['profesionalismo.maltratoAlCliente', 'profesionalismo.incitaALaBaja']);
const WARNING_PREFIX_RE = /^\s*\[(advertencia|oportunidad de mejora)/i;

/**
 * Arma la evidencia por criterio y los motivos para pedir revisión humana.
 * `transcript` debe ser el mismo texto (enmascarado) que se le mandó a la IA.
 */
export function buildHumanReviewFlags(audit: any, transcript: string, calibration?: CalibrationReport | null): HumanReviewFlags {
  const motivos: ReviewReason[] = [];
  const evidencia: CriterionEvidence[] = [];
  const calByKey = new Map((calibration?.criteria || []).map((c) => [c.key, c]));

  for (const c of AUDIT_CRITERIA) {
    const item = get(audit, c.key) || {};
    const status = String(item.status || '');
    const obs = String(item.observacion || '');
    const ev = String(item.evidencia || '').slice(0, 600);
    const conf = item.confianza === 'alta' || item.confianza === 'media' || item.confianza === 'baja' ? item.confianza : null;
    const err = isError(c.key, status);
    const estado: EvidenceState = status === 'N/A' ? 'no_aplica' : classifyEvidence(transcript, ev);
    evidencia.push({ key: c.key, label: c.label, status, evidencia: ev, confianza: conf, estado });
    const add = (motivo: string, prioridad: 'alta' | 'media') => motivos.push({ criterio: c.key, label: c.label, motivo, prioridad });
    const prio = c.critical ? 'alta' : 'media';

    if (err && estado === 'no_encontrada') {
      add('Marcó error con una cita que no aparece en el chat: puede ser un error de la IA.', 'alta');
    } else if (err && estado === 'sin_evidencia') {
      add('Marcó error sin citar evidencia del chat.', prio);
    }
    if (conf === 'baja' && (err || c.critical)) {
      add(`La IA indicó confianza baja${err ? ' al marcar el error' : ' en un criterio PEC'}.`, prio);
    }
    if (!err && status === 'Correcto' && !NEGATIVE_CRITERIA.has(c.key) && SAYS_FAILURE_RE.test(obs) && !WARNING_PREFIX_RE.test(obs)) {
      add('La observación describe una falla pero el criterio quedó "Correcto".', prio);
    }
    if (err && SAYS_OK_RE.test(obs) && !SAYS_FAILURE_RE.test(obs)) {
      add('La observación dice que estuvo bien pero el criterio quedó "Incorrecto".', prio);
    }
    const cal = calByKey.get(c.key);
    if (cal?.tendency === 'sobreexigente' && err) {
      add(`En este criterio Calidad anuló ${cal.overturnedPct}% de los errores que marcó la IA.`, 'media');
    }
    if (cal?.tendency === 'permisiva' && !err && c.critical) {
      add(`En este criterio PEC la IA dejó pasar ${cal.missedPct}% de los errores que marcó Calidad.`, 'alta');
    }
  }

  motivos.sort((a, b) => (a.prioridad === b.prioridad ? 0 : a.prioridad === 'alta' ? -1 : 1));
  return { requerida: motivos.length > 0, motivos, evidencia };
}
