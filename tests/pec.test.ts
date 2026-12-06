// Lógica PEC oficial: tiene que seguir funcionando exactamente igual, con o sin aprendizajes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { finalizeOfficialScoring } from '../src/utils/officialRules.ts';
import { makeAudit } from './helpers.ts';

const PEC = [
  'errorCritico.resolucion',
  'errorCritico.registroEnSistemas',
  'errorCritico.gestionRelacionada',
  'profesionalismo.maltratoAlCliente'
];

for (const key of PEC) {
  test(`PEC: ${key} Incorrecto anula el puntaje y reprueba`, () => {
    const a = makeAudit({ [key]: 'Incorrecto' }, { [key]: 'No registró la gestión del cliente.' });
    const { hasCriticalError } = finalizeOfficialScoring(a, null);
    assert.equal(hasCriticalError, true);
    assert.equal(a.overallScore, 0);
    assert.equal(a.tuvoCritico, 'Sí');
    assert.equal(a.qaReport.dictamenFinal, 'Reprobado (PEC)');
    assert.equal(a.qaReport.evaluacionGlosario.tipoImpactoGeneral, 'Error Crítico (PEC)');
  });
}

test('Sin PEC y sin errores: 100 % y Aprobado', () => {
  const a = makeAudit();
  finalizeOfficialScoring(a, null);
  assert.equal(a.overallScore, 1);
  assert.equal(a.tuvoCritico, 'No');
  assert.equal(a.qaReport.dictamenFinal, 'Aprobado');
});

test('Error no crítico descuenta su peso (Gestión de retención = 15) sin anular', () => {
  const a = makeAudit(
    { 'conocimientoProcesos.gestionDeRetencion': 'Incorrecto' },
    { 'conocimientoProcesos.gestionDeRetencion': 'No ofreció ninguna herramienta de retención vigente.' }
  );
  finalizeOfficialScoring(a, null);
  assert.equal(a.tuvoCritico, 'No');
  assert.equal(a.overallScore, 0.85);
  assert.equal(a.qaReport.dictamenFinal, 'Aprobado');
});

test('Regla oficial: omitir "precio de lista vigente" nunca es PEC de Resolución', () => {
  const a = makeAudit(
    { 'errorCritico.resolucion': 'Incorrecto' },
    { 'errorCritico.resolucion': 'Omitió aclarar que finalizado el plazo abonará el precio de lista vigente.' }
  );
  finalizeOfficialScoring(a, null);
  assert.equal(a.errorCritico.resolucion.status, 'Correcto');
  assert.equal(a.tuvoCritico, 'No');
  assert.notEqual(a.overallScore, 0);
});

test('Regla oficial: palabra clave crítica en la observación escala a PEC aunque la IA diga Correcto', () => {
  const a = makeAudit({}, { 'profesionalismo.maltratoAlCliente': 'El operador hizo un cierre sin transferir al cliente.' });
  finalizeOfficialScoring(a, null);
  assert.equal(a.profesionalismo.maltratoAlCliente.status, 'Incorrecto');
  assert.equal(a.tuvoCritico, 'Sí');
  assert.equal(a.overallScore, 0);
});

test('Las reglas oficiales se aplican después del bloque de aprendizajes en el servidor', () => {
  const src = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  const promptUse = src.indexOf('${learningBlock ?');
  const finalize = src.indexOf('finalizeOfficialScoring(auditResponse, resolvedRigidity)');
  assert.ok(promptUse > 0 && finalize > promptUse, 'finalizeOfficialScoring debe correr después de armar el prompt con aprendizajes');
  // Y no queda otro camino que puntúe sin pasar por la regla oficial.
  assert.equal((src.match(/applyQualityFlexibilityAndScoring\(/g) || []).length, 0);
});
