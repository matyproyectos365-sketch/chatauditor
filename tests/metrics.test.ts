import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeEvalMetrics } from '../src/learning/evalMetrics.ts';
import { classifyDisagreement, computeLearningStats, detectRecurringPatterns } from '../src/learning/stats.ts';
import type { LearningCase, LearningEntry } from '../src/learning/types.ts';

test('métricas del banco: exactitud, precisión, recall, FP, FN, PEC, veredicto y puntaje', () => {
  const m = computeEvalMetrics([
    {
      caseId: '1',
      reference: { criteria: { 'errorCritico.resolucion': 'Incorrecto', 'errorNoCritico.saludoInicial': 'Correcto', 'errorNoCritico.resumen': 'Incorrecto' }, score: 0, pec: true, dictamen: 'Reprobado (PEC)' },
      predicted: { criteria: { 'errorCritico.resolucion': 'Correcto', 'errorNoCritico.saludoInicial': 'Incorrecto', 'errorNoCritico.resumen': 'Incorrecto' }, score: 0.9, pec: false, dictamen: 'Aprobado' }
    },
    {
      caseId: '2',
      reference: { criteria: { 'errorNoCritico.saludoInicial': 'Correcto' }, score: 1, pec: false, dictamen: 'Aprobado' },
      predicted: { criteria: { 'errorNoCritico.saludoInicial': 'Correcto' }, score: 1, pec: false, dictamen: 'Aprobado' }
    }
  ]);
  assert.equal(m.criteriaCompared, 4);
  assert.equal(m.exactMatchPct, 50);
  assert.equal(m.tp, 1);
  assert.equal(m.fp, 1);
  assert.equal(m.fn, 1);
  assert.equal(m.tn, 1);
  assert.equal(m.precision, 50);
  assert.equal(m.recall, 50);
  assert.equal(m.pecMatchPct, 50);
  assert.equal(m.pecMissed, 1);
  assert.equal(m.verdictMatchPct, 50);
  assert.equal(m.meanAbsScoreDiffPts, 45);
});

test('clasifica errores de la IA', () => {
  assert.equal(classifyDisagreement('errorCritico.resolucion', 'Correcto', 'Incorrecto'), 'pec_no_detectado');
  assert.equal(classifyDisagreement('errorNoCritico.resumen', 'Correcto', 'Incorrecto'), 'error_no_detectado');
  assert.equal(classifyDisagreement('errorNoCritico.resumen', 'Incorrecto', 'Correcto'), 'penalizacion_incorrecta');
  assert.equal(classifyDisagreement('errorCritico.gestionRelacionada', 'Correcto', 'N/A'), 'confusion_no_aplica');
});

const base = (p: Partial<LearningEntry>): LearningEntry => ({
  id: Math.random().toString(36), caseId: null, criterio: 'errorNoCritico.resumen', tipoResultado: 'incorrecto', geminiStatus: 'Correcto',
  geminiObservacion: '', auditorStatus: 'Incorrecto', justificacion: 'x', evidencia: '', reglaGlosario: '', canal: 'WhatsApp IN',
  formulario: 'F', tipoGestion: 'otra', chatExcerpt: '', origen: 'auditor', estado: 'aprobado', version: 1, conflictoCon: [],
  patternKey: null, createdBy: 'a', createdAt: '2026-11-01T00:00:00Z', updatedBy: 'a', updatedAt: '2026-11-01T00:00:00Z',
  decidedBy: null, decidedAt: null, decisionNote: null, ...p
});

test('detecta errores repetidos (3+), ignora rechazados y desactivados', () => {
  const entries = [base({}), base({}), base({ estado: 'pendiente' }), base({ estado: 'rechazado' }), base({ estado: 'desactivado' })];
  const p = detectRecurringPatterns(entries, 3);
  assert.equal(p.length, 1);
  assert.equal(p[0].count, 3);
  assert.equal(p[0].kind, 'error_no_detectado');
  assert.equal(detectRecurringPatterns(entries.slice(0, 2), 3).length, 0);
});

test('estadísticas con filtros por canal, criterio, estado y período', () => {
  const cases: LearningCase[] = [
    { id: 'c1', auditRef: 'r1', chatTranscript: '', canal: 'WhatsApp IN', formulario: 'F', tipoGestion: 'otra',
      geminiCriteria: { 'errorNoCritico.resumen': 'Correcto', 'errorNoCritico.saludoInicial': 'Correcto' },
      referenceCriteria: { 'errorNoCritico.resumen': 'Incorrecto', 'errorNoCritico.saludoInicial': 'Correcto' },
      geminiScore: 1, referenceScore: 0.95, geminiPec: false, referencePec: false, geminiDictamen: 'Aprobado', referenceDictamen: 'Aprobado',
      split: 'entrenamiento', createdBy: 'a', createdAt: '2026-11-10T00:00:00Z' },
    { id: 'c2', auditRef: 'r2', chatTranscript: '', canal: 'Mail', formulario: 'F', tipoGestion: 'otra',
      geminiCriteria: { 'errorNoCritico.resumen': 'Correcto' }, referenceCriteria: { 'errorNoCritico.resumen': 'Correcto' },
      geminiScore: 1, referenceScore: 1, geminiPec: false, referencePec: false, geminiDictamen: null, referenceDictamen: null,
      split: 'prueba', createdBy: 'b', createdAt: '2026-12-01T00:00:00Z' }
  ];
  const all = computeLearningStats(cases, [base({}), base({ estado: 'pendiente', canal: 'Mail' })]);
  assert.equal(all.concordance.criteriaCompared, 3);
  assert.equal(all.concordance.agreementPct, 66.7);
  assert.equal(all.totals.aprobado, 1);
  assert.equal(all.totals.pendiente, 1);
  assert.equal(all.cases.prueba, 1);
  assert.equal(all.monthly.length, 2);
  const mail = computeLearningStats(cases, [base({}), base({ estado: 'pendiente', canal: 'Mail' })], { canal: 'Mail' });
  assert.equal(mail.concordance.agreementPct, 100);
  assert.equal(mail.totals.total, 1);
  const nov = computeLearningStats(cases, [], { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(nov.cases.total, 1);
  const crit = computeLearningStats(cases, [], { criterio: 'errorNoCritico.saludoInicial' });
  assert.equal(crit.concordance.criteriaCompared, 1);
});
