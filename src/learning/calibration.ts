// Calibración por criterio contra el criterio humano.
//
// Con los casos que Calidad ya revisó (learning_cases: lo que dijo la IA vs. lo que
// decidió la persona) se mide, criterio por criterio, hacia dónde se equivoca la IA:
//   - "sobreexigente": marca errores que Calidad después anula (falsos positivos).
//   - "permisiva": deja pasar errores que Calidad sí marca (falsos negativos).
// Esa tendencia se le avisa a la IA en el prompt para que corrija el sesgo, igual que
// un supervisor le diría a un auditor nuevo "en este punto estás siendo muy duro".
//
// Solo se usan casos del grupo de ENTRENAMIENTO: el grupo de prueba queda limpio para
// que el banco de pruebas mida si la calibración realmente ayuda.
import { AUDIT_CRITERIA } from '../utils/learningFeedback';
import { cohenKappa, isErrorStatus } from './evalMetrics';

export { cohenKappa };
import type { LearningCase } from './types';

export type CalibrationTendency = 'sobreexigente' | 'permisiva' | 'alineada' | 'pocos_datos';

export interface CriterionCalibration {
  key: string;
  label: string;
  critical: boolean;
  compared: number;
  /** La IA marcó error. */
  aiErrors: number;
  /** Calidad marcó error. */
  humanErrors: number;
  /** IA marcó error y Calidad no. */
  fp: number;
  /** Calidad marcó error y la IA no. */
  fn: number;
  agreementPct: number | null;
  /** Kappa de Cohen (acuerdo corregido por azar), de -1 a 1. */
  kappa: number | null;
  /** Parte de los errores marcados por la IA que Calidad anuló. */
  overturnedPct: number | null;
  /** Parte de los errores de Calidad que la IA no vio. */
  missedPct: number | null;
  tendency: CalibrationTendency;
}

export interface CalibrationReport {
  casesUsed: number;
  generatedAt: string;
  criteria: CriterionCalibration[];
  overall: { compared: number; agreementPct: number | null; kappa: number | null };
}

export interface CalibrationOptions {
  /** Mínimo de casos comparados para opinar sobre un criterio. */
  minCompared?: number;
  /** Mínimo de errores (de la IA o de Calidad) para calcular la tasa. */
  minFlags?: number;
  /** Tasa a partir de la cual se considera sesgo. */
  biasRate?: number;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : null);

export function computeCalibration(cases: LearningCase[], opts: CalibrationOptions = {}): CalibrationReport {
  const minCompared = opts.minCompared ?? 8;
  const minFlags = opts.minFlags ?? 3;
  const biasRate = opts.biasRate ?? 0.3;
  const train = cases.filter((c) => c.split !== 'prueba');

  let oTp = 0, oFp = 0, oFn = 0, oTn = 0;
  const criteria: CriterionCalibration[] = AUDIT_CRITERIA.map((c) => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    for (const cs of train) {
      const ai = cs.geminiCriteria?.[c.key];
      const human = cs.referenceCriteria?.[c.key];
      if (!ai || !human) continue;
      const aiErr = isErrorStatus(c.key, ai);
      const huErr = isErrorStatus(c.key, human);
      if (aiErr && huErr) tp++;
      else if (aiErr) fp++;
      else if (huErr) fn++;
      else tn++;
    }
    oTp += tp; oFp += fp; oFn += fn; oTn += tn;
    const compared = tp + fp + fn + tn;
    const aiErrors = tp + fp;
    const humanErrors = tp + fn;
    const overturned = aiErrors > 0 ? fp / aiErrors : 0;
    const missed = humanErrors > 0 ? fn / humanErrors : 0;
    let tendency: CalibrationTendency = 'alineada';
    if (compared < minCompared) tendency = 'pocos_datos';
    else {
      const over = aiErrors >= minFlags && overturned >= biasRate;
      const under = humanErrors >= minFlags && missed >= biasRate;
      if (over && (!under || fp >= fn)) tendency = 'sobreexigente';
      else if (under) tendency = 'permisiva';
    }
    return {
      key: c.key,
      label: c.label,
      critical: Boolean(c.critical),
      compared,
      aiErrors,
      humanErrors,
      fp,
      fn,
      agreementPct: pct(tp + tn, compared),
      kappa: cohenKappa(tp, fp, fn, tn),
      overturnedPct: pct(fp, aiErrors),
      missedPct: pct(fn, humanErrors),
      tendency
    };
  });

  const oN = oTp + oFp + oFn + oTn;
  return {
    casesUsed: train.length,
    generatedAt: new Date().toISOString(),
    criteria,
    overall: { compared: oN, agreementPct: pct(oTp + oTn, oN), kappa: cohenKappa(oTp, oFp, oFn, oTn) }
  };
}

/**
 * Bloque para el prompt. Solo menciona criterios con sesgo comprobado y nunca
 * contradice las reglas oficiales: el texto lo recuerda explícitamente.
 */
export function renderCalibrationBlock(report: CalibrationReport, maxItems = 8): string {
  const biased = report.criteria
    .filter((c) => c.tendency === 'sobreexigente' || c.tendency === 'permisiva')
    .sort((a, b) => (b.fp + b.fn) - (a.fp + a.fn))
    .slice(0, maxItems);
  if (biased.length === 0) return '';
  const lines = biased.map((c) => {
    if (c.tendency === 'sobreexigente') {
      return `- ${c.label} (${c.key}): marcaste "Incorrecto" ${c.aiErrors} veces y Calidad lo anuló en ${c.fp} (${c.overturnedPct}%). Antes de marcarlo, exigí una cita concreta del chat que lo pruebe; si la evidencia es dudosa o depende de interpretación, corresponde "Correcto" (con ADVERTENCIA si el criterio lo permite).`;
    }
    return `- ${c.label} (${c.key}): Calidad marcó ${c.humanErrors} errores y no detectaste ${c.fn} (${c.missedPct}%). Revisá este punto con especial atención, línea por línea, antes de darlo por "Correcto".`;
  });
  return [
    '====================================================',
    'CALIBRACIÓN CON CALIDAD (tendencias medidas en auditorías revisadas por personas)',
    '====================================================',
    `Sobre ${report.casesUsed} auditorías revisadas por Calidad, en estos criterios te desviaste del criterio humano:`,
    ...lines,
    'Esto ajusta tu forma de mirar, no las reglas: el glosario oficial, las reglas PEC y los pesos siguen mandando siempre.'
  ].join('\n');
}
