import type { ChatAudit, CriterionCorrection, TrainingChatExample } from '../types';

/**
 * Criterios de la grilla "Glosario Calidad BOT" que se comparan entre la IA y el auditor.
 * La clave es "bloque.criterio", igual que en ChatAudit.
 */
export interface AuditCriterionDef {
  key: string;
  label: string;
  critical: boolean;
}

export const AUDIT_CRITERIA: AuditCriterionDef[] = [
  { key: 'errorCritico.resolucion', label: 'Resolución (PEC)', critical: true },
  { key: 'errorCritico.registroEnSistemas', label: 'Registro en sistemas (PEC)', critical: true },
  { key: 'errorCritico.gestionRelacionada', label: 'Gestión relacionada (PEC)', critical: true },
  { key: 'profesionalismo.maltratoAlCliente', label: 'Maltrato al cliente (PEC)', critical: true },
  { key: 'errorNoCritico.saludoInicial', label: 'Saludo inicial', critical: false },
  { key: 'errorNoCritico.resumen', label: 'Resumen', critical: false },
  { key: 'errorNoCritico.despedida', label: 'Despedida', critical: false },
  { key: 'errorNoCritico.sla', label: 'SLA', critical: false },
  { key: 'profesionalismo.predisposicion', label: 'Predisposición', critical: false },
  { key: 'profesionalismo.manejoDeTransaccion', label: 'Manejo de transacción', critical: false },
  { key: 'profesionalismo.cordialidad', label: 'Cordialidad', critical: false },
  { key: 'profesionalismo.ortografia', label: 'Ortografía', critical: false },
  { key: 'profesionalismo.incitaALaBaja', label: 'Incita a la baja', critical: false },
  { key: 'conocimientoProcesos.informacionPlazosFacturacion', label: 'Información de plazos y facturación', critical: false },
  { key: 'conocimientoProcesos.gestionDeRetencion', label: 'Gestión de retención', critical: false },
  { key: 'conocimientoProcesos.gestionDeResolucion', label: 'Gestión de resolución', critical: false },
  { key: 'conocimientoProducto.informacionDeProducto', label: 'Información de producto', critical: false },
  { key: 'conocimientoProducto.precioDeProducto', label: 'Precio de producto', critical: false },
  { key: 'conocimientoSistemas.webcall', label: 'WebCall', critical: false },
  { key: 'conocimientoSistemas.crm', label: 'CRM', critical: false },
  { key: 'conocimientoSistemas.whatsapp', label: 'WhatsApp', critical: false },
  { key: 'conocimientoSistemas.intranet', label: 'Intranet', critical: false }
];

const CRITERIA_BY_KEY = new Map(AUDIT_CRITERIA.map((c) => [c.key, c]));

export const criterionLabel = (key: string): string => CRITERIA_BY_KEY.get(key)?.label || key;

type CriterionLike = { status?: unknown; observacion?: unknown } | undefined;

function readCriterion(audit: Partial<ChatAudit> | null | undefined, key: string): CriterionLike {
  if (!audit) return undefined;
  const [block, name] = key.split('.');
  const section = (audit as Record<string, unknown>)[block];
  if (!section || typeof section !== 'object') return undefined;
  const item = (section as Record<string, unknown>)[name];
  return item && typeof item === 'object' ? (item as CriterionLike) : undefined;
}

/** Normaliza estados para comparar ("correcto " == "Correcto", "N/A" == "n/a"). */
export function normalizeStatus(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');
}

/** Devuelve { "bloque.criterio": estado } con los estados que tenga la auditoría. */
export function extractCriteriaStatuses(audit: Partial<ChatAudit> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of AUDIT_CRITERIA) {
    const status = readCriterion(audit, c.key)?.status;
    if (typeof status === 'string' && status.trim()) out[c.key] = status.trim().slice(0, 60);
  }
  return out;
}

/** Criterios donde el auditor humano cambió lo que había dicho la IA. */
export function computeCriterionCorrections(
  aiAudit: Partial<ChatAudit> | null | undefined,
  humanAudit: Partial<ChatAudit> | null | undefined
): CriterionCorrection[] {
  if (!aiAudit || !humanAudit) return [];
  const out: CriterionCorrection[] = [];
  for (const c of AUDIT_CRITERIA) {
    const ai = readCriterion(aiAudit, c.key);
    const human = readCriterion(humanAudit, c.key);
    const aiStatus = typeof ai?.status === 'string' ? ai.status : '';
    const humanStatus = typeof human?.status === 'string' ? human.status : '';
    if (!aiStatus || !humanStatus) continue;
    if (normalizeStatus(aiStatus) === normalizeStatus(humanStatus)) continue;
    const humanObs = typeof human?.observacion === 'string' ? human.observacion.trim() : '';
    const aiObs = typeof ai?.observacion === 'string' ? ai.observacion.trim() : '';
    out.push({
      key: c.key,
      label: c.label,
      aiStatus,
      humanStatus,
      // Solo guardamos la observación si el auditor la reescribió: si quedó la de la IA no explica la corrección.
      humanNote: humanObs && humanObs !== aiObs ? humanObs.slice(0, 400) : undefined
    });
  }
  return out;
}

export function sanitizeCriteriaMap(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (CRITERIA_BY_KEY.has(k) && typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 60);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeCorrections(raw: unknown): CriterionCorrection[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CriterionCorrection[] = [];
  for (const item of raw.slice(0, AUDIT_CRITERIA.length)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const key = typeof o.key === 'string' ? o.key : '';
    if (!CRITERIA_BY_KEY.has(key)) continue;
    const aiStatus = typeof o.aiStatus === 'string' ? o.aiStatus.trim().slice(0, 60) : '';
    const humanStatus = typeof o.humanStatus === 'string' ? o.humanStatus.trim().slice(0, 60) : '';
    if (!aiStatus || !humanStatus) continue;
    const humanNote = typeof o.humanNote === 'string' && o.humanNote.trim() ? o.humanNote.trim().slice(0, 400) : undefined;
    out.push({ key, label: criterionLabel(key), aiStatus, humanStatus, humanNote });
  }
  return out.length > 0 ? out : undefined;
}

// ---------------------------------------------------------------------------
// Medición de concordancia IA vs. auditor humano
// ---------------------------------------------------------------------------

const isFail = (status: string | undefined) => normalizeStatus(status) === 'incorrecto';

/** "PEC" si algún criterio crítico quedó Incorrecto. */
export function hasCriticalError(criteria: Record<string, string>): boolean {
  return AUDIT_CRITERIA.some((c) => c.critical && isFail(criteria[c.key]));
}

export interface CriteriaComparison {
  compared: number;
  agreed: number;
  pecAgreed: boolean;
  disagreements: { key: string; label: string; expected: string; got: string }[];
}

export function compareCriteria(
  expected: Record<string, string>,
  got: Record<string, string>
): CriteriaComparison {
  let compared = 0;
  let agreed = 0;
  const disagreements: CriteriaComparison['disagreements'] = [];
  for (const c of AUDIT_CRITERIA) {
    const e = expected[c.key];
    const g = got[c.key];
    if (!e || !g) continue;
    compared++;
    if (normalizeStatus(e) === normalizeStatus(g)) agreed++;
    else disagreements.push({ key: c.key, label: c.label, expected: e, got: g });
  }
  return {
    compared,
    agreed,
    pecAgreed: hasCriticalError(expected) === hasCriticalError(got),
    disagreements
  };
}

export interface ConcordanceSummary {
  /** Casos que tienen estados de la IA y del auditor. */
  casesMeasured: number;
  criteriaCompared: number;
  criteriaAgreementPct: number;
  /** Casos donde la IA y el auditor coinciden en si hubo error crítico (PEC). */
  pecAgreementPct: number;
  /** Casos que el auditor aceptó sin cambiar ningún criterio. */
  untouchedPct: number;
  perCriterion: { key: string; label: string; compared: number; corrected: number; agreementPct: number }[];
  byMonth: { month: string; cases: number; criteriaAgreementPct: number; pecAgreementPct: number }[];
}

const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

/**
 * Concordancia "en producción": compara lo que la IA dijo con lo que dejó el auditor
 * en cada auditoría que se envió a la autoalimentación.
 * Si la IA aprende, el % debería subir de un mes a otro (menos correcciones).
 */
export function summarizeConcordance(examples: TrainingChatExample[]): ConcordanceSummary {
  const measured = examples.filter(
    (ex) => ex.aiCriteria && ex.humanCriteria && Object.keys(ex.aiCriteria).length > 0
  );
  const perKey = new Map<string, { compared: number; corrected: number }>();
  const byMonth = new Map<string, { cases: number; compared: number; agreed: number; pec: number }>();
  let compared = 0;
  let agreed = 0;
  let pecAgreed = 0;
  let untouched = 0;

  for (const ex of measured) {
    const cmp = compareCriteria(ex.humanCriteria!, ex.aiCriteria!);
    if (cmp.compared === 0) continue;
    compared += cmp.compared;
    agreed += cmp.agreed;
    if (cmp.pecAgreed) pecAgreed++;
    if (cmp.disagreements.length === 0) untouched++;
    for (const c of AUDIT_CRITERIA) {
      if (!ex.humanCriteria![c.key] || !ex.aiCriteria![c.key]) continue;
      const slot = perKey.get(c.key) || { compared: 0, corrected: 0 };
      slot.compared++;
      if (cmp.disagreements.some((d) => d.key === c.key)) slot.corrected++;
      perKey.set(c.key, slot);
    }
    const month = (ex.createdAt || '').slice(0, 7) || 'sin fecha';
    const m = byMonth.get(month) || { cases: 0, compared: 0, agreed: 0, pec: 0 };
    m.cases++;
    m.compared += cmp.compared;
    m.agreed += cmp.agreed;
    if (cmp.pecAgreed) m.pec++;
    byMonth.set(month, m);
  }

  const cases = Array.from(byMonth.values()).reduce((a, m) => a + m.cases, 0);
  return {
    casesMeasured: cases,
    criteriaCompared: compared,
    criteriaAgreementPct: pct(agreed, compared),
    pecAgreementPct: pct(pecAgreed, cases),
    untouchedPct: pct(untouched, cases),
    perCriterion: AUDIT_CRITERIA.map((c) => {
      const s = perKey.get(c.key) || { compared: 0, corrected: 0 };
      return {
        key: c.key,
        label: c.label,
        compared: s.compared,
        corrected: s.corrected,
        agreementPct: pct(s.compared - s.corrected, s.compared)
      };
    })
      .filter((r) => r.compared > 0)
      .sort((a, b) => b.corrected - a.corrected || a.agreementPct - b.agreementPct),
    byMonth: Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({
        month,
        cases: m.cases,
        criteriaAgreementPct: pct(m.agreed, m.compared),
        pecAgreementPct: pct(m.pec, m.cases)
      }))
  };
}

// ---------------------------------------------------------------------------
// Patrones de corrección recurrentes (se inyectan como reglas cortas en el prompt)
// ---------------------------------------------------------------------------

export interface CorrectionPattern {
  key: string;
  label: string;
  aiStatus: string;
  humanStatus: string;
  count: number;
  sampleNote?: string;
}

/**
 * Agrupa las correcciones de todos los casos activos: "la IA puso X y el auditor lo
 * cambió a Y" N veces. Sirve para que la IA aprenda sesgos sistemáticos aunque el caso
 * puntual no sea parecido al chat que se audita.
 */
export function aggregateCorrectionPatterns(
  examples: TrainingChatExample[],
  minCount = 2,
  maxPatterns = 8
): CorrectionPattern[] {
  const map = new Map<string, CorrectionPattern>();
  for (const ex of examples) {
    if (!ex.active || !ex.corrections) continue;
    for (const c of ex.corrections) {
      const id = `${c.key}|${normalizeStatus(c.aiStatus)}|${normalizeStatus(c.humanStatus)}`;
      const slot = map.get(id) || {
        key: c.key,
        label: c.label || criterionLabel(c.key),
        aiStatus: c.aiStatus,
        humanStatus: c.humanStatus,
        count: 0
      };
      slot.count++;
      if (!slot.sampleNote && c.humanNote) slot.sampleNote = c.humanNote;
      map.set(id, slot);
    }
  }
  return Array.from(map.values())
    .filter((p) => p.count >= minCount)
    .sort((a, b) => b.count - a.count)
    .slice(0, maxPatterns);
}

/** Observaciones por criterio ("bloque.criterio" -> texto). */
export function extractCriteriaObservations(audit: Partial<ChatAudit> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of AUDIT_CRITERIA) {
    const obs = readCriterion(audit, c.key)?.observacion;
    if (typeof obs === 'string' && obs.trim()) out[c.key] = obs.trim().slice(0, 1500);
  }
  return out;
}
