// Perfil de cómo audita Calidad, sacado solo de las auditorías humanas.
//
// La calibración (calibration.ts) necesita que la IA haya auditado el mismo chat para
// comparar, y eso exige traer el chat (Botmaker o columna "Chat") y gastar una llamada
// a la IA por fila. Mientras eso no pasa, la IA no aprende nada de la planilla.
//
// Este perfil usa SOLO lo que decidió Calidad, así que sirve apenas se sube la planilla:
//   - con qué frecuencia Calidad marca cada criterio como error (la "tasa base"),
//   - qué motivos escribe cuando lo marca (sus observaciones),
//   - qué otros criterios marca junto con Resolución cuando hay PEC.
// Con eso la IA sabe, por ejemplo, que Calidad casi nunca marca Saludo o Despedida y
// que la Resolución PEC suele venir de saltear herramientas obligatorias de retención.
//
// Además, en criterios que Calidad prácticamente nunca marca, un error de la IA con
// evidencia débil se baja a advertencia (sin descuento) y queda a la vista para que
// una persona lo revise. Nunca se toca un criterio PEC.
import { AUDIT_CRITERIA } from '../utils/learningFeedback';
import { maskPII } from '../utils/piiMask';
import { isErrorStatus } from './evalMetrics';

export interface HumanReferenceRow {
  criteria: Record<string, string>;
  observaciones?: Record<string, string>;
}

export interface HumanReason {
  texto: string;
  veces: number;
}

export interface CriterionHumanProfile {
  key: string;
  label: string;
  critical: boolean;
  /** Auditorías de Calidad que evaluaron el criterio. */
  n: number;
  /** Cuántas veces Calidad lo marcó como error. */
  errors: number;
  ratePct: number | null;
  /** Motivos que escribió Calidad al marcarlo (más frecuentes primero). */
  reasons: HumanReason[];
  /** Solo Resolución: otros criterios que Calidad marcó en el mismo chat cuando hubo PEC. */
  together?: { key: string; label: string; veces: number }[];
}

export interface HumanProfile {
  audits: number;
  /** Auditorías de Calidad sin ningún error marcado. */
  cleanPct: number | null;
  avgErrorsPerAudit: number | null;
  criteria: CriterionHumanProfile[];
  generatedAt: string;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Agrupa observaciones parecidas ("saltea obligatoria", "Saltea obligatorias.") y enmascara datos personales. */
function normalizeReason(s: string): string {
  return maskPII(String(s || ''))
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:.;,]+|[\s\-–—:.;,]+$/g, '')
    .slice(0, 140);
}
const reasonKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]/g, '')
    .replace(/s\b/g, '')
    .trim();

const TRUNCATED_RE = /\b(que|de|del|en|a|al|el|la|los|las|y|o|por|con|para)$/i;

export function computeHumanProfile(rows: HumanReferenceRow[]): HumanProfile {
  const valid = rows.filter((r) => r && r.criteria && Object.keys(r.criteria).length > 0);
  let errorTotal = 0;
  let clean = 0;
  for (const r of valid) {
    const errs = AUDIT_CRITERIA.filter((c) => isErrorStatus(c.key, r.criteria[c.key])).length;
    errorTotal += errs;
    if (errs === 0) clean++;
  }

  const criteria = AUDIT_CRITERIA.map((c) => {
    let n = 0;
    let errors = 0;
    const reasons = new Map<string, HumanReason>();
    const together = new Map<string, number>();
    for (const r of valid) {
      const st = r.criteria[c.key];
      if (!st) continue;
      n++;
      if (!isErrorStatus(c.key, st)) continue;
      errors++;
      const obs = normalizeReason(r.observaciones?.[c.key] || '');
      // Observaciones mínimas o cortadas ("reten", "info p", "indica que") no le dicen nada a la IA.
      if (obs.length >= 8 && !TRUNCATED_RE.test(obs)) {
        const k = reasonKey(obs);
        const prev = reasons.get(k);
        if (prev) prev.veces++;
        else reasons.set(k, { texto: obs, veces: 1 });
      }
      if (c.key === 'errorCritico.resolucion') {
        for (const o of AUDIT_CRITERIA) {
          if (o.key !== c.key && isErrorStatus(o.key, r.criteria[o.key])) together.set(o.key, (together.get(o.key) || 0) + 1);
        }
      }
    }
    const out: CriterionHumanProfile = {
      key: c.key,
      label: c.label,
      critical: Boolean(c.critical),
      n,
      errors,
      ratePct: n > 0 ? round1((errors / n) * 100) : null,
      reasons: Array.from(reasons.values()).sort((a, b) => b.veces - a.veces).slice(0, 5)
    };
    if (c.key === 'errorCritico.resolucion') {
      out.together = Array.from(together.entries())
        .map(([key, veces]) => ({ key, label: AUDIT_CRITERIA.find((x) => x.key === key)?.label || key, veces }))
        .sort((a, b) => b.veces - a.veces);
    }
    return out;
  });

  return {
    audits: valid.length,
    cleanPct: valid.length ? round1((clean / valid.length) * 100) : null,
    avgErrorsPerAudit: valid.length ? Math.round((errorTotal / valid.length) * 100) / 100 : null,
    criteria,
    generatedAt: new Date().toISOString()
  };
}

export const humanProfileMinAudits = () => Number(process.env.LEARNING_HUMAN_PROFILE_MIN) || 20;

/** Criterios que Calidad casi nunca marca: tasa menor al 2% con suficientes auditorías. */
export function rarelyFailed(profile: HumanProfile, minAudits = humanProfileMinAudits()): CriterionHumanProfile[] {
  return profile.criteria.filter((c) => c.n >= minAudits && c.ratePct !== null && c.ratePct < 2);
}

/** Bloque para el prompt. Vacío si no hay suficientes auditorías humanas. */
export function renderHumanProfileBlock(profile: HumanProfile | null, minAudits = humanProfileMinAudits()): string {
  if (!profile || profile.audits < minAudits) return '';
  const rareAll = rarelyFailed(profile, minAudits);
  // En PEC no se le pide a la IA que sea más permisiva: dejar pasar un PEC es peor.
  const rare = rareAll.filter((c) => !c.critical);
  const failing = profile.criteria
    .filter((c) => c.n >= minAudits && c.errors > 0 && !rareAll.includes(c))
    .sort((a, b) => (b.ratePct || 0) - (a.ratePct || 0));

  const lines: string[] = [
    '====================================================',
    `CÓMO AUDITA CALIDAD (${profile.audits} auditorías hechas por personas)`,
    '====================================================',
    `Tu objetivo es decidir como decide Calidad. En estas auditorías, ${profile.cleanPct}% de los chats no tuvo ningún error y el promedio fue ${profile.avgErrorsPerAudit} errores por chat. Si tu auditoría marca bastante más que eso, revisá cada error: probablemente estás siendo más estricto que Calidad.`
  ];
  if (rare.length) {
    lines.push(
      '',
      `Criterios que Calidad prácticamente nunca marca como error: ${rare.map((c) => `${c.label} (${c.errors} de ${c.n})`).join(', ')}.`,
      'En estos, marcá "Incorrecto" solo ante una falla evidente que puedas citar textualmente y con confianza alta. Un detalle de forma, una frase mejorable o algo que "podría haber sido mejor" es "Correcto" (como mucho ADVERTENCIA sin descuento).'
    );
  }
  if (failing.length) {
    lines.push('', 'Criterios que Calidad sí marca, con la frecuencia y los motivos que escribió:');
    for (const c of failing) {
      const motivos = c.reasons.length
        ? ` Motivos de Calidad: ${c.reasons.map((r) => `"${r.texto}"${r.veces > 1 ? ` (${r.veces})` : ''}`).join('; ')}.`
        : '';
      lines.push(`- ${c.label}: ${c.errors} de ${c.n} (${c.ratePct}%).${motivos}`);
    }
  }
  const res = profile.criteria.find((c) => c.key === 'errorCritico.resolucion');
  if (res && res.errors >= 3 && res.together?.length) {
    const top = res.together.filter((t) => t.veces >= 2).slice(0, 4);
    if (top.length) {
      lines.push(
        '',
        `Cuando Calidad marcó Resolución como PEC (${res.errors} veces), en el mismo chat también marcó: ${top
          .map((t) => `${t.label} ${t.veces} veces`)
          .join(', ')}. Para Calidad, la Resolución PEC es la consecuencia de una falla de fondo en la gestión (por ejemplo saltear herramientas obligatorias de retención, usar una herramienta no autorizada o informar mal el producto o los plazos). Si marcás Resolución PEC, nombrá esa falla y marcá también el criterio donde ocurrió; si no encontrás ninguna, revisá si de verdad corresponde.`
      );
    }
  }
  lines.push('Esto describe cómo decide Calidad; no cambia las reglas: el glosario oficial, las reglas PEC y los pesos siguen mandando siempre.');
  return lines.join('\n');
}

export interface PriorAdjustment {
  criterio: string;
  label: string;
  antes: string;
  motivo: string;
}

const get = (obj: any, path: string) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * En criterios NO críticos que Calidad casi nunca marca, baja a "Correcto" con
 * ADVERTENCIA (sin descuento) un error de la IA que no tiene evidencia firme:
 * confianza no "alta", o cita que no aparece en el chat, o sin cita.
 * Los criterios PEC no se tocan nunca. Devuelve qué cambió para mostrarlo.
 */
export function applyHumanPrior(
  audit: any,
  profile: HumanProfile | null,
  evidenceByKey: Map<string, { estado: string; confianza: string | null }>,
  minAudits = humanProfileMinAudits()
): PriorAdjustment[] {
  if (!profile || profile.audits < minAudits) return [];
  const out: PriorAdjustment[] = [];
  for (const c of rarelyFailed(profile, minAudits)) {
    if (c.critical) continue;
    const item = get(audit, c.key);
    if (!item || typeof item !== 'object') continue;
    const status = String(item.status || '');
    if (!isErrorStatus(c.key, status)) continue;
    const ev = evidenceByKey.get(c.key);
    const firm = ev && ev.confianza === 'alta' && (ev.estado === 'verificada' || ev.estado === 'omision');
    if (firm) continue;
    const why =
      !ev || ev.estado === 'sin_evidencia'
        ? 'sin cita del chat'
        : ev.estado === 'no_encontrada'
          ? 'con una cita que no aparece en el chat'
          : `con confianza ${ev.confianza || 'sin indicar'}`;
    const motivo = `La IA lo marcó "${status}" ${why}, y Calidad lo marcó como error solo ${c.errors} de ${c.n} veces. Se dejó como advertencia sin descuento.`;
    item.status = 'Correcto';
    item.severity = 'ADVERTENCIA';
    const prevObs = String(item.observacion || '').replace(/^\[Advertencia - Sin descuento\]\s*/i, '');
    item.observacion = `[Advertencia - Sin descuento] (Ajustado al criterio de Calidad) ${prevObs}`.trim().slice(0, 600);
    out.push({ criterio: c.key, label: c.label, antes: status, motivo });
  }
  return out;
}

export const humanPriorEnabled = () => String(process.env.LEARNING_HUMAN_PRIOR ?? 'true').toLowerCase() !== 'false';
