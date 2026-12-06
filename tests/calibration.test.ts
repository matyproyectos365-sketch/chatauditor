// Calibración contra Calidad, control de evidencia y alertas de revisión humana.
// Todo sin IA: son reglas deterministas sobre datos de ejemplo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeCalibration, renderCalibrationBlock } from '../src/learning/calibration.ts';
import { cohenKappa, computeEvalMetrics, computeReviewFlagMetrics } from '../src/learning/evalMetrics.ts';
import { buildHumanReviewFlags, classifyEvidence, quoteAppearsIn } from '../src/utils/evidenceCheck.ts';
import { AUDIT_CRITERIA } from '../src/utils/learningFeedback.ts';
import type { LearningCase } from '../src/learning/types.ts';
import { makeAudit } from './helpers.ts';

const allCorrect = () => Object.fromEntries(AUDIT_CRITERIA.map((c) => [c.key, 'Correcto']));
let n = 0;
function mkCase(ai: Record<string, string>, human: Record<string, string>, split: 'entrenamiento' | 'prueba' = 'entrenamiento'): LearningCase {
  n++;
  return {
    id: `c${n}`, auditRef: null, chatTranscript: 'x', canal: 'WhatsApp IN', formulario: 'F', tipoGestion: 'otra',
    geminiCriteria: { ...allCorrect(), ...ai }, referenceCriteria: { ...allCorrect(), ...human },
    geminiScore: null, referenceScore: null, geminiPec: null, referencePec: null, geminiDictamen: null, referenceDictamen: null,
    split, createdBy: 't', createdAt: new Date().toISOString()
  };
}

test('kappa de Cohen: acuerdo perfecto, azar y desacuerdo', () => {
  assert.equal(cohenKappa(5, 0, 0, 5), 1);
  assert.equal(cohenKappa(0, 0, 0, 10), 1); // los dos dicen siempre "sin error"
  assert.equal(cohenKappa(0, 5, 5, 0), -1);
  // Ejemplo de manual: 20 sí/sí, 5 sí/no, 10 no/sí, 15 no/no → kappa 0.40
  assert.equal(cohenKappa(20, 5, 10, 15), 0.4);
  assert.equal(cohenKappa(0, 0, 0, 0), null);
});

test('el banco de pruebas informa kappa global y por criterio', () => {
  const m = computeEvalMetrics([
    { caseId: 'a', reference: { criteria: allCorrect(), score: 1, pec: false, dictamen: 'Aprobado' }, predicted: { criteria: allCorrect(), score: 1, pec: false, dictamen: 'Aprobado' } }
  ]);
  assert.equal(m.kappa, 1);
  assert.ok(m.perCriterion.every((c) => c.kappa === 1));
});

test('calibración: detecta criterio sobreexigente y permisivo; ignora el grupo de prueba', () => {
  const saludo = 'errorNoCritico.saludoInicial';
  const resol = 'errorCritico.resolucion';
  const cases: LearningCase[] = [];
  // Saludo: la IA marca error en 5 casos y Calidad anula 4 → sobreexigente.
  for (let i = 0; i < 4; i++) cases.push(mkCase({ [saludo]: 'Incorrecto' }, {}));
  cases.push(mkCase({ [saludo]: 'Incorrecto' }, { [saludo]: 'Incorrecto' }));
  // Resolución (PEC): Calidad marca 4 errores y la IA ve solo 1 → permisiva.
  for (let i = 0; i < 3; i++) cases.push(mkCase({}, { [resol]: 'Incorrecto' }));
  cases.push(mkCase({ [resol]: 'Incorrecto' }, { [resol]: 'Incorrecto' }));
  // Casos de prueba con el sesgo contrario: no deben contar.
  for (let i = 0; i < 20; i++) cases.push(mkCase({ [resol]: 'Incorrecto' }, { [resol]: 'Incorrecto' }, 'prueba'));

  const r = computeCalibration(cases);
  assert.equal(r.casesUsed, 9);
  const s = r.criteria.find((c) => c.key === saludo)!;
  assert.equal(s.tendency, 'sobreexigente');
  assert.equal(s.fp, 4);
  assert.equal(s.overturnedPct, 80);
  const pr = r.criteria.find((c) => c.key === resol)!;
  assert.equal(pr.tendency, 'permisiva');
  assert.equal(pr.missedPct, 75);
  assert.equal(r.criteria.find((c) => c.key === 'errorNoCritico.despedida')!.tendency, 'alineada');

  const block = renderCalibrationBlock(r);
  assert.match(block, /Saludo inicial.*Calidad lo anuló en 4 \(80%\)/);
  assert.match(block, /Resolución \(PEC\).*no detectaste 3 \(75%\)/);
  assert.match(block, /reglas PEC .* siguen mandando/);
});

test('calibración: con pocos casos no opina y no agrega nada al prompt', () => {
  const r = computeCalibration([mkCase({ 'errorNoCritico.resumen': 'Incorrecto' }, {})]);
  assert.ok(r.criteria.every((c) => c.tendency === 'pocos_datos'));
  assert.equal(renderCalibrationBlock(r), '');
});

const CHAT = `[10:02] Cliente: Hola, quiero dar de baja porque aumentó mucho. Mi DNI es [DNI_1].
[10:05] Operador: Te puedo ofrecer 50% de descuento por 6 meses.
[10:06] Cliente: Bueno, me quedo.
[10:07] Operador: Listo, ya quedó aplicado.`;

test('evidencia: cita literal, casi literal (tildes, puntuación, una palabra cambiada) e inventada', () => {
  assert.equal(quoteAppearsIn(CHAT, 'Te puedo ofrecer 50% de descuento por 6 meses'), true);
  assert.equal(quoteAppearsIn(CHAT, 'te puedo ofrecer un 50% de descuento por seis meses'), true);
  assert.equal(quoteAppearsIn(CHAT, 'quiero dar de baja porque aumento mucho'), true);
  assert.equal(quoteAppearsIn(CHAT, 'Le informo que la baja se hace en 48 horas'), false);
  assert.equal(classifyEvidence(CHAT, '"Mi DNI es [DNI_1]" y "ya quedó aplicado"'), 'verificada');
  assert.equal(classifyEvidence(CHAT, '"Le informo que la baja se hace en 48 horas"'), 'no_encontrada');
  assert.equal(classifyEvidence(CHAT, 'OMISIÓN: no informó la fecha de baja'), 'omision');
  assert.equal(classifyEvidence(CHAT, ''), 'sin_evidencia');
  assert.equal(classifyEvidence(CHAT, 'El operador fue amable en general'), 'sin_evidencia');
});

test('revisión humana: auditoría limpia y con evidencia verificada no pide revisión', () => {
  const a = makeAudit();
  a.conocimientoProcesos.gestionDeRetencion = { status: 'Correcto', observacion: 'Ofreció retención', evidencia: '"Te puedo ofrecer 50% de descuento por 6 meses"', confianza: 'alta' };
  const f = buildHumanReviewFlags(a, CHAT);
  assert.equal(f.requerida, false);
  assert.equal(f.evidencia.find((e) => e.key === 'conocimientoProcesos.gestionDeRetencion')!.estado, 'verificada');
});

test('revisión humana: cita inventada, error sin evidencia, contradicción y confianza baja en PEC', () => {
  const a = makeAudit();
  a.errorNoCritico.despedida = { status: 'Incorrecto', observacion: 'No se despidió', evidencia: '"Chau, no te llamo más"' };
  a.errorNoCritico.resumen = { status: 'Incorrecto', observacion: 'Falta resumen', evidencia: '' };
  a.errorNoCritico.saludoInicial = { status: 'Correcto', observacion: 'El operador no saludó al cliente', evidencia: '' };
  a.errorCritico.resolucion = { status: 'Correcto', observacion: 'Retuvo', evidencia: '', confianza: 'baja' };
  a.conocimientoProducto.precioDeProducto = { status: 'Incorrecto', observacion: 'Informó correctamente el precio', evidencia: 'OMISIÓN: no aclaró precio de lista' };
  const f = buildHumanReviewFlags(a, CHAT);
  const by = (k: string) => f.motivos.filter((m) => m.criterio === k).map((m) => m.motivo).join(' | ');
  assert.equal(f.requerida, true);
  assert.match(by('errorNoCritico.despedida'), /no aparece en el chat/);
  assert.match(by('errorNoCritico.resumen'), /sin citar evidencia/);
  assert.match(by('errorNoCritico.saludoInicial'), /describe una falla/);
  assert.match(by('errorCritico.resolucion'), /confianza baja/);
  assert.match(by('conocimientoProducto.precioDeProducto'), /dice que estuvo bien/);
  assert.equal(f.motivos[0].prioridad, 'alta'); // primero lo más importante
  // Una advertencia explícita no es contradicción.
  const b = makeAudit();
  b.errorNoCritico.saludoInicial = { status: 'Correcto', severity: 'ADVERTENCIA', observacion: '[Advertencia - Sin descuento] no saludó por el nombre' };
  // En criterios redactados en negativo, "no maltrató" no es contradicción.
  b.profesionalismo.maltratoAlCliente = { status: 'Correcto', observacion: 'El operador no maltrató ni omitió respeto al cliente' };
  assert.equal(buildHumanReviewFlags(b, CHAT).requerida, false);
});

test('revisión humana: usa la calibración (error en criterio sobreexigente, PEC en criterio permisivo)', () => {
  const cases: LearningCase[] = [];
  for (let i = 0; i < 4; i++) cases.push(mkCase({ 'errorNoCritico.saludoInicial': 'Incorrecto' }, {}));
  for (let i = 0; i < 4; i++) cases.push(mkCase({}, { 'errorCritico.registroEnSistemas': 'Incorrecto' }));
  const cal = computeCalibration(cases);
  const a = makeAudit();
  a.errorNoCritico.saludoInicial = { status: 'Incorrecto', observacion: 'x', evidencia: 'OMISIÓN: no saludó' };
  const f = buildHumanReviewFlags(a, CHAT, cal);
  assert.ok(f.motivos.some((m) => m.criterio === 'errorNoCritico.saludoInicial' && /anuló 100%/.test(m.motivo)));
  assert.ok(f.motivos.some((m) => m.criterio === 'errorCritico.registroEnSistemas' && /dejó pasar 100%/.test(m.motivo)));
});

test('servidor: calibración en el prompt, revisión antes de las reglas oficiales, sin tocar el puntaje', () => {
  const src = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('${calibrationBlock ?'), 'el bloque de calibración va en el prompt');
  assert.match(src, /learningMode === "full" && calibrationEnabled\(\)/); // el banco "sin aprendizajes" no lo usa
  const flags = src.indexOf('buildHumanReviewFlags(auditResponse');
  const official = src.indexOf('finalizeOfficialScoring(auditResponse');
  assert.ok(flags > 0 && official > flags, 'la revisión se arma sobre lo que dijo la IA, antes de las reglas oficiales');
  assert.ok(src.includes('"evidencia": la frase EXACTA'));
  assert.ok(src.includes('MÉTODO DE DECISIÓN'));
});

test('banco: mide si las alertas de revisión apuntan a desacuerdos reales con Calidad', () => {
  const ref = { ...allCorrect(), 'errorNoCritico.resumen': 'Incorrecto', 'errorNoCritico.despedida': 'Incorrecto' };
  const pred = { ...allCorrect(), 'errorNoCritico.saludoInicial': 'Incorrecto', 'errorNoCritico.despedida': 'Incorrecto' };
  // Desacuerdos: saludo (IA sí, Calidad no) y resumen (IA no, Calidad sí). Alertas: saludo y despedida.
  const m = computeReviewFlagMetrics([{ flaggedKeys: ['errorNoCritico.saludoInicial', 'errorNoCritico.despedida'], predicted: pred, reference: ref }]);
  assert.deepEqual(
    { flagged: m.flagged, ok: m.flaggedThatDisagree, dis: m.disagreements, cov: m.disagreementsFlagged, p: m.precisionPct, c: m.coveragePct },
    { flagged: 2, ok: 1, dis: 2, cov: 1, p: 50, c: 50 }
  );
});
