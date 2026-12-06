// Métricas del banco de pruebas: compara la auditoría de la IA contra la
// evaluación de referencia validada por Calidad.
import { AUDIT_CRITERIA, normalizeStatus } from '../utils/learningFeedback';

export interface EvalCaseInput {
  caseId: string;
  reference: { criteria: Record<string, string>; score: number | null; pec: boolean | null; dictamen: string | null };
  predicted: { criteria: Record<string, string>; score: number | null; pec: boolean | null; dictamen: string | null };
}

export interface CriterionMetrics {
  key: string;
  label: string;
  compared: number;
  exact: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  recall: number | null;
  /** Acuerdo con Calidad corregido por azar (kappa de Cohen, -1 a 1). */
  kappa: number | null;
}

export interface EvalMetrics {
  cases: number;
  criteriaCompared: number;
  exactMatchPct: number;
  /** "Positivo" = la IA marca un error (Incorrecto / SLA fuera de término). */
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  recall: number | null;
  /** Kappa de Cohen global (error / no error, todos los criterios). */
  kappa: number | null;
  pecMatchPct: number;
  /** PEC que Calidad marcó y la IA no detectó. */
  pecMissed: number;
  /** PEC que la IA marcó y Calidad no. */
  pecFalseAlarm: number;
  verdictMatchPct: number;
  meanAbsScoreDiffPts: number | null;
  perCriterion: CriterionMetrics[];
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const ratio = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : null);

/** Kappa de Cohen para dos evaluadores con decisión binaria (error / no error). */
export function cohenKappa(tp: number, fp: number, fn: number, tn: number): number | null {
  const n = tp + fp + fn + tn;
  if (n === 0) return null;
  const po = (tp + tn) / n;
  const pYes = ((tp + fp) / n) * ((tp + fn) / n);
  const pNo = ((fn + tn) / n) * ((fp + tn) / n);
  const pe = pYes + pNo;
  if (pe >= 1) return po === 1 ? 1 : null; // todos iguales: acuerdo perfecto o indefinido
  return Math.round(((po - pe) / (1 - pe)) * 100) / 100;
}

export function isErrorStatus(criterio: string, status: string | undefined): boolean {
  const s = normalizeStatus(status);
  if (!s || s === 'correcto' || s === 'n/a' || s === 'no aplica') return false;
  if (criterio === 'errorNoCritico.sla') return true; // cualquier estado SLA distinto de Correcto descuenta
  return s === 'incorrecto';
}

export function normalizeVerdict(dictamen: string | null | undefined, pec: boolean | null, score: number | null): string {
  if (pec) return 'reprobado_pec';
  const d = normalizeStatus(dictamen);
  if (d.includes('pec')) return 'reprobado_pec';
  if (d.startsWith('reprobado')) return 'reprobado';
  if (d.startsWith('aprobado')) return 'aprobado';
  if (typeof score === 'number') return score >= 0.85 ? 'aprobado' : 'reprobado';
  return 'desconocido';
}

export function computeEvalMetrics(items: EvalCaseInput[]): EvalMetrics {
  const per = new Map<string, CriterionMetrics>();
  for (const c of AUDIT_CRITERIA) {
    per.set(c.key, { key: c.key, label: c.label, compared: 0, exact: 0, tp: 0, fp: 0, fn: 0, tn: 0, precision: null, recall: null, kappa: null });
  }
  let pecMatch = 0;
  let pecMissed = 0;
  let pecFalse = 0;
  let verdictMatch = 0;
  let scoreDiffSum = 0;
  let scoreDiffN = 0;

  for (const it of items) {
    for (const c of AUDIT_CRITERIA) {
      const ref = it.reference.criteria[c.key];
      const got = it.predicted.criteria[c.key];
      if (!ref || !got) continue;
      const m = per.get(c.key)!;
      m.compared++;
      if (normalizeStatus(ref) === normalizeStatus(got)) m.exact++;
      const refErr = isErrorStatus(c.key, ref);
      const gotErr = isErrorStatus(c.key, got);
      if (gotErr && refErr) m.tp++;
      else if (gotErr && !refErr) m.fp++;
      else if (!gotErr && refErr) m.fn++;
      else m.tn++;
    }
    const refPec = Boolean(it.reference.pec);
    const gotPec = Boolean(it.predicted.pec);
    if (refPec === gotPec) pecMatch++;
    else if (refPec) pecMissed++;
    else pecFalse++;
    if (
      normalizeVerdict(it.reference.dictamen, it.reference.pec, it.reference.score) ===
      normalizeVerdict(it.predicted.dictamen, it.predicted.pec, it.predicted.score)
    ) {
      verdictMatch++;
    }
    if (typeof it.reference.score === 'number' && typeof it.predicted.score === 'number') {
      scoreDiffSum += Math.abs(it.reference.score - it.predicted.score) * 100;
      scoreDiffN++;
    }
  }

  let compared = 0, exact = 0, tp = 0, fp = 0, fn = 0, tn = 0;
  const perCriterion = Array.from(per.values()).map((m) => {
    compared += m.compared; exact += m.exact; tp += m.tp; fp += m.fp; fn += m.fn; tn += m.tn;
    return { ...m, precision: ratio(m.tp, m.tp + m.fp), recall: ratio(m.tp, m.tp + m.fn), kappa: cohenKappa(m.tp, m.fp, m.fn, m.tn) };
  });

  const n = items.length;
  return {
    cases: n,
    criteriaCompared: compared,
    exactMatchPct: ratio(exact, compared) ?? 0,
    tp, fp, fn, tn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    kappa: cohenKappa(tp, fp, fn, tn),
    pecMatchPct: ratio(pecMatch, n) ?? 0,
    pecMissed,
    pecFalseAlarm: pecFalse,
    verdictMatchPct: ratio(verdictMatch, n) ?? 0,
    meanAbsScoreDiffPts: scoreDiffN ? round1(scoreDiffSum / scoreDiffN) : null,
    perCriterion: perCriterion.filter((m) => m.compared > 0)
  };
}

export interface ReviewFlagMetrics {
  /** Criterios que la IA marcó "para revisar". */
  flagged: number;
  /** De esos, en cuántos Calidad decidió distinto que la IA (la alerta era útil). */
  flaggedThatDisagree: number;
  /** Desacuerdos totales IA vs. Calidad. */
  disagreements: number;
  /** Desacuerdos que estaban marcados para revisar. */
  disagreementsFlagged: number;
  /** % de alertas que señalaban un desacuerdo real. */
  precisionPct: number | null;
  /** % de desacuerdos que la alerta cubrió. */
  coveragePct: number | null;
}

/**
 * ¿Sirven las alertas de "revisión humana"? Compara los criterios marcados para
 * revisar con los criterios donde Calidad efectivamente decidió distinto.
 */
export function computeReviewFlagMetrics(
  items: { flaggedKeys: string[]; predicted: Record<string, string>; reference: Record<string, string> }[]
): ReviewFlagMetrics {
  let flagged = 0, flaggedThatDisagree = 0, disagreements = 0, disagreementsFlagged = 0;
  for (const it of items) {
    const flaggedSet = new Set(it.flaggedKeys);
    for (const c of AUDIT_CRITERIA) {
      const ref = it.reference[c.key];
      const got = it.predicted[c.key];
      if (!ref || !got) continue;
      const disagree = isErrorStatus(c.key, ref) !== isErrorStatus(c.key, got);
      const isFlagged = flaggedSet.has(c.key);
      if (isFlagged) flagged++;
      if (disagree) disagreements++;
      if (isFlagged && disagree) {
        flaggedThatDisagree++;
        disagreementsFlagged++;
      }
    }
  }
  return {
    flagged,
    flaggedThatDisagree,
    disagreements,
    disagreementsFlagged,
    precisionPct: ratio(flaggedThatDisagree, flagged),
    coveragePct: ratio(disagreementsFlagged, disagreements)
  };
}
