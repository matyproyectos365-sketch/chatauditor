// Estadísticas de aprendizaje y detección de errores repetidos de la IA.
import { AUDIT_CRITERIA, criterionLabel, normalizeStatus } from '../utils/learningFeedback';
import { CRITICAL_CRITERIA } from './features';
import { isErrorStatus } from './evalMetrics';
import type { LearningCase, LearningEntry, LearningStatus } from './types';

export type ErrorKind =
  | 'penalizacion_incorrecta' // IA marcó error, Calidad no
  | 'error_no_detectado' // Calidad marcó error, IA no
  | 'pec_no_detectado' // criterio crítico: Calidad marcó PEC, IA no
  | 'confusion_no_aplica' // uno dijo N/A y el otro no
  | 'otro';

export const ERROR_KIND_LABELS: Record<ErrorKind, string> = {
  penalizacion_incorrecta: 'Penalización incorrecta',
  error_no_detectado: 'Error no detectado',
  pec_no_detectado: 'Error crítico (PEC) no detectado',
  confusion_no_aplica: 'Confusión entre Correcto y No aplica',
  otro: 'Otra diferencia'
};

const isNa = (s: string) => ['n/a', 'no aplica', 'na'].includes(normalizeStatus(s));

export function classifyDisagreement(criterio: string, gemini: string, human: string): ErrorKind {
  if (isNa(gemini) !== isNa(human)) return 'confusion_no_aplica';
  const g = isErrorStatus(criterio, gemini);
  const h = isErrorStatus(criterio, human);
  if (h && !g) return CRITICAL_CRITERIA.has(criterio) ? 'pec_no_detectado' : 'error_no_detectado';
  if (g && !h) return 'penalizacion_incorrecta';
  return 'otro';
}

export interface LearningStatsFilters {
  canal?: string;
  formulario?: string;
  criterio?: string;
  auditor?: string;
  estado?: LearningStatus;
  from?: string; // YYYY-MM-DD
  to?: string;
}

const inRange = (iso: string, f: LearningStatsFilters) => {
  const d = iso.slice(0, 10);
  if (f.from && d < f.from) return false;
  if (f.to && d > f.to) return false;
  return true;
};

export function filterCases(cases: LearningCase[], f: LearningStatsFilters): LearningCase[] {
  return cases.filter(
    (c) =>
      (!f.canal || c.canal === f.canal) &&
      (!f.formulario || c.formulario === f.formulario) &&
      (!f.auditor || c.createdBy === f.auditor) &&
      inRange(c.createdAt, f)
  );
}

export function filterEntries(entries: LearningEntry[], f: LearningStatsFilters): LearningEntry[] {
  return entries.filter(
    (e) =>
      (!f.canal || e.canal === f.canal) &&
      (!f.formulario || e.formulario === f.formulario) &&
      (!f.criterio || e.criterio === f.criterio) &&
      (!f.auditor || e.createdBy === f.auditor) &&
      (!f.estado || e.estado === f.estado) &&
      inRange(e.createdAt, f)
  );
}

export interface RecurringPattern {
  patternKey: string;
  criterio: string;
  label: string;
  canal: string;
  geminiStatus: string;
  auditorStatus: string;
  kind: ErrorKind;
  count: number;
  entryIds: string[];
}

export const patternKeyOf = (criterio: string, canal: string, gemini: string, human: string) =>
  `${criterio}|${canal}|${normalizeStatus(gemini)}>${normalizeStatus(human)}`;

/** Correcciones que se repiten (mismo criterio, canal y sentido). Rechazadas y desactivadas no cuentan. */
export function detectRecurringPatterns(entries: LearningEntry[], minCount = 3): RecurringPattern[] {
  const map = new Map<string, RecurringPattern>();
  for (const e of entries) {
    if (e.origen !== 'auditor' || e.estado === 'rechazado' || e.estado === 'desactivado') continue;
    if (!e.geminiStatus || normalizeStatus(e.geminiStatus) === normalizeStatus(e.auditorStatus)) continue;
    const key = patternKeyOf(e.criterio, e.canal, e.geminiStatus, e.auditorStatus);
    const p = map.get(key) || {
      patternKey: key,
      criterio: e.criterio,
      label: criterionLabel(e.criterio),
      canal: e.canal,
      geminiStatus: e.geminiStatus,
      auditorStatus: e.auditorStatus,
      kind: classifyDisagreement(e.criterio, e.geminiStatus, e.auditorStatus),
      count: 0,
      entryIds: []
    };
    p.count++;
    p.entryIds.push(e.id);
    map.set(key, p);
  }
  return Array.from(map.values())
    .filter((p) => p.count >= minCount)
    .sort((a, b) => b.count - a.count);
}

export function suggestionText(p: RecurringPattern): string {
  return (
    `${ERROR_KIND_LABELS[p.kind]} repetida en ${p.canal}: la IA marcó "${p.geminiStatus}" en "${p.label}" y Calidad lo corrigió a "${p.auditorStatus}" en ${p.count} casos. ` +
    `Antes de marcar "${p.geminiStatus}" en este criterio, verificá la regla del glosario y la evidencia del chat.`
  );
}

export interface LearningStats {
  totals: Record<LearningStatus | 'total', number>;
  cases: { total: number; entrenamiento: number; prueba: number };
  concordance: {
    criteriaCompared: number;
    agreementPct: number;
    pecAgreementPct: number;
  };
  perCriterion: {
    key: string;
    label: string;
    compared: number;
    agreementPct: number;
    byKind: Partial<Record<ErrorKind, number>>;
  }[];
  perCanal: { canal: string; compared: number; agreementPct: number }[];
  monthly: { month: string; cases: number; agreementPct: number; pecAgreementPct: number }[];
  exceptionsNotRecognized: { criterio: string; label: string; count: number }[];
  glossaryMisreads: { regla: string; count: number }[];
  recurring: RecurringPattern[];
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function computeLearningStats(
  allCases: LearningCase[],
  allEntries: LearningEntry[],
  filters: LearningStatsFilters = {},
  recurringMin = 3
): LearningStats {
  const cases = filterCases(allCases, filters);
  const entries = filterEntries(allEntries, filters);

  const totals = { total: entries.length, pendiente: 0, aprobado: 0, rechazado: 0, observacion: 0, desactivado: 0 };
  for (const e of entries) totals[e.estado]++;

  const perKey = new Map<string, { compared: number; agreed: number; byKind: Partial<Record<ErrorKind, number>> }>();
  const perCanal = new Map<string, { compared: number; agreed: number }>();
  const monthly = new Map<string, { cases: number; compared: number; agreed: number; pec: number }>();
  let compared = 0, agreed = 0, pecAgreed = 0, pecCases = 0;

  for (const c of cases) {
    let cCompared = 0, cAgreed = 0;
    for (const def of AUDIT_CRITERIA) {
      if (filters.criterio && def.key !== filters.criterio) continue;
      const g = c.geminiCriteria[def.key];
      const h = c.referenceCriteria[def.key];
      if (!g || !h) continue;
      const slot = perKey.get(def.key) || { compared: 0, agreed: 0, byKind: {} };
      slot.compared++;
      cCompared++;
      if (normalizeStatus(g) === normalizeStatus(h)) {
        slot.agreed++;
        cAgreed++;
      } else {
        const kind = classifyDisagreement(def.key, g, h);
        slot.byKind[kind] = (slot.byKind[kind] || 0) + 1;
      }
      perKey.set(def.key, slot);
    }
    compared += cCompared;
    agreed += cAgreed;
    const canal = perCanal.get(c.canal) || { compared: 0, agreed: 0 };
    canal.compared += cCompared;
    canal.agreed += cAgreed;
    perCanal.set(c.canal, canal);
    const pecOk = c.geminiPec !== null && c.referencePec !== null ? c.geminiPec === c.referencePec : null;
    if (pecOk !== null) {
      pecCases++;
      if (pecOk) pecAgreed++;
    }
    const month = c.createdAt.slice(0, 7);
    const m = monthly.get(month) || { cases: 0, compared: 0, agreed: 0, pec: 0 };
    m.cases++;
    m.compared += cCompared;
    m.agreed += cAgreed;
    if (pecOk) m.pec++;
    monthly.set(month, m);
  }

  const exc = new Map<string, number>();
  const glossary = new Map<string, number>();
  for (const e of entries) {
    if (e.estado === 'rechazado') continue;
    if (e.tipoResultado === 'excepcion_autorizada') exc.set(e.criterio, (exc.get(e.criterio) || 0) + 1);
    if (e.reglaGlosario.trim() && e.origen === 'auditor') {
      const k = e.reglaGlosario.trim().slice(0, 120);
      glossary.set(k, (glossary.get(k) || 0) + 1);
    }
  }

  return {
    totals,
    cases: {
      total: cases.length,
      entrenamiento: cases.filter((c) => c.split === 'entrenamiento').length,
      prueba: cases.filter((c) => c.split === 'prueba').length
    },
    concordance: {
      criteriaCompared: compared,
      agreementPct: pct(agreed, compared),
      pecAgreementPct: pct(pecAgreed, pecCases)
    },
    perCriterion: Array.from(perKey.entries())
      .map(([key, s]) => ({ key, label: criterionLabel(key), compared: s.compared, agreementPct: pct(s.agreed, s.compared), byKind: s.byKind }))
      .sort((a, b) => a.agreementPct - b.agreementPct),
    perCanal: Array.from(perCanal.entries()).map(([canal, s]) => ({ canal, compared: s.compared, agreementPct: pct(s.agreed, s.compared) })),
    monthly: Array.from(monthly.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => ({ month, cases: m.cases, agreementPct: pct(m.agreed, m.compared), pecAgreementPct: pct(m.pec, m.cases) })),
    exceptionsNotRecognized: Array.from(exc.entries()).map(([criterio, count]) => ({ criterio, label: criterionLabel(criterio), count })),
    glossaryMisreads: Array.from(glossary.entries()).map(([regla, count]) => ({ regla, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    recurring: detectRecurringPatterns(entries, recurringMin)
  };
}
