import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLearningBlock, selectLearningsForAudit } from '../src/learning/retrieval.ts';
import { deriveOutcomeType, extractConversationFeatures } from '../src/learning/features.ts';
import type { LearningEntry } from '../src/learning/types.ts';

let n = 0;
function entry(p: Partial<LearningEntry>): LearningEntry {
  n++;
  const now = new Date().toISOString();
  return {
    id: `e${n}`, caseId: `c${n}`, criterio: 'conocimientoProducto.precioDeProducto', tipoResultado: 'incorrecto',
    geminiStatus: 'Correcto', geminiObservacion: '', auditorStatus: 'Incorrecto', justificacion: 'No informó el precio final.',
    evidencia: '', reglaGlosario: '', canal: 'WhatsApp IN', formulario: 'BOT - Solicitud de baja', tipoGestion: 'retencion',
    chatExcerpt: '', origen: 'auditor', estado: 'aprobado', version: 1, conflictoCon: [], patternKey: null,
    createdBy: 'a@x.com', createdAt: now, updatedBy: 'a@x.com', updatedAt: now, decidedBy: 's@x.com', decidedAt: now, decisionNote: null,
    ...p
  };
}

const precioChat = 'Cliente: quiero dar de baja Clarín.com porque aumentó mucho, no puedo pagarlo. Operador: te ofrezco 50% de descuento por 6 meses en Clarín.com';
const papelChat = 'Cliente: el diario papel no llega, el canillita no hace el reparto. Operador: genero el reclamo de entrega CTR-123';

test('recupera por criterio solo aprendizajes aprobados y parecidos', () => {
  const entries = [
    entry({ chatExcerpt: precioChat }),
    entry({ chatExcerpt: precioChat, estado: 'pendiente' }),
    entry({ chatExcerpt: precioChat, estado: 'rechazado' }),
    entry({ chatExcerpt: papelChat, criterio: 'errorCritico.registroEnSistemas' })
  ];
  const r = selectLearningsForAudit(entries, {
    transcript: 'Cliente: me sube mucho Clarín.com, quiero la baja, no puedo pagar. Operador: puedo ofrecerte 50% de descuento',
    canal: 'WhatsApp IN'
  });
  assert.deepEqual(r.selected.map((s) => s.entry.id), [entries[0].id]);
  assert.equal(r.selected[0].entry.criterio, 'conocimientoProducto.precioDeProducto');
});

test('si nada es suficientemente parecido, no inventa antecedentes', () => {
  const r = selectLearningsForAudit([entry({ chatExcerpt: papelChat })], { transcript: precioChat, canal: 'Mail' });
  assert.equal(r.selected.length, 0);
  const block = renderLearningBlock(r, (t) => t);
  assert.match(block, /No hay antecedentes validados suficientemente parecidos/);
  assert.match(block, /PREVALECEN sobre cualquier antecedente/);
});

test('máximo 2 por criterio y respeta el tope total', () => {
  const entries = Array.from({ length: 6 }, () => entry({ chatExcerpt: precioChat }));
  const r = selectLearningsForAudit(entries, { transcript: precioChat, canal: 'WhatsApp IN' });
  assert.equal(r.selected.length, 2);
});

test('mismo canal e intención suman similitud', () => {
  const a = entry({ chatExcerpt: precioChat, canal: 'WhatsApp IN' });
  const b = entry({ chatExcerpt: precioChat, canal: 'Mail' });
  const r = selectLearningsForAudit([a, b], { transcript: precioChat, canal: 'WhatsApp IN', perCriterion: 2 });
  assert.equal(r.selected[0].entry.id, a.id);
  assert.ok(r.selected[0].similarity > r.selected[1].similarity);
});

test('patrones aprobados del sistema se mandan como errores recurrentes; pendientes no', () => {
  const p1 = entry({ origen: 'sugerencia_sistema', justificacion: 'Patrón aprobado X' });
  const p2 = entry({ origen: 'sugerencia_sistema', justificacion: 'Patrón pendiente Y', estado: 'pendiente' });
  const block = renderLearningBlock(selectLearningsForAudit([p1, p2], { transcript: precioChat, canal: '' }), (t) => t);
  assert.match(block, /Patrón aprobado X/);
  assert.doesNotMatch(block, /Patrón pendiente Y/);
});

test('rasgos: intención del cliente y comportamiento del operador', () => {
  const f = extractConversationFeatures(precioChat);
  assert.ok(f.intenciones.includes('baja_por_precio'));
  assert.ok(f.intenciones.includes('pide_baja'));
  assert.ok(f.comportamiento.includes('ofrece_promo'));
  assert.equal(f.tipoGestion, 'retencion');
});

test('tipos de resultado: correcto, incorrecto, no aplica, error crítico, excepción', () => {
  assert.equal(deriveOutcomeType('errorNoCritico.saludoInicial', 'Correcto'), 'correcto');
  assert.equal(deriveOutcomeType('errorNoCritico.saludoInicial', 'Incorrecto'), 'incorrecto');
  assert.equal(deriveOutcomeType('errorCritico.gestionRelacionada', 'N/A'), 'no_aplica');
  assert.equal(deriveOutcomeType('errorCritico.resolucion', 'Incorrecto'), 'error_critico');
  assert.equal(deriveOutcomeType('errorNoCritico.resumen', 'Correcto', true), 'excepcion_autorizada');
});
