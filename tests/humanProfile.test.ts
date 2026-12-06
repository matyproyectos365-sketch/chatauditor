// Perfil de Calidad: cálculo, texto para la IA y ajuste de errores sin evidencia firme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_CRITERIA } from '../src/utils/learningFeedback.ts';
import { applyHumanPrior, computeHumanProfile, rarelyFailed, renderHumanProfileBlock } from '../src/learning/humanProfile.ts';

const allOk = () => Object.fromEntries(AUDIT_CRITERIA.map((c) => [c.key, c.key === 'errorCritico.gestionRelacionada' ? 'N/A' : 'Correcto']));

/** 40 auditorías: 30 limpias, 6 con Resolución + Retención (saltea obligatoria), 4 con SLA. */
function rows() {
  const out: { criteria: Record<string, string>; observaciones: Record<string, string> }[] = [];
  for (let i = 0; i < 30; i++) out.push({ criteria: allOk(), observaciones: {} });
  for (let i = 0; i < 6; i++) {
    const c = allOk();
    c['errorCritico.resolucion'] = 'Incorrecto';
    c['conocimientoProcesos.gestionDeRetencion'] = 'Incorrecto';
    out.push({
      criteria: c,
      observaciones: {
        'errorCritico.resolucion': i % 2 ? 'saltea obligatoria' : 'Saltea obligatorias.',
        'conocimientoProcesos.gestionDeRetencion': 'saltea herramienta obligatoria',
        // datos personales en la observación: no deben llegar a la IA
        'errorNoCritico.saludoInicial': 'DNI 30123456'
      }
    });
  }
  for (let i = 0; i < 4; i++) {
    const c = allOk();
    c['errorNoCritico.sla'] = 'Tiempo primer respuesta (incorrecta)';
    out.push({ criteria: c, observaciones: { 'errorNoCritico.sla': `${8 + i} minutos` } });
  }
  return out;
}

test('calcula tasa por criterio, chats limpios, motivos agrupados y lo que acompaña a la Resolución PEC', () => {
  const p = computeHumanProfile(rows());
  assert.equal(p.audits, 40);
  assert.equal(p.cleanPct, 75);
  assert.equal(p.avgErrorsPerAudit, 0.4);
  const res = p.criteria.find((c) => c.key === 'errorCritico.resolucion')!;
  assert.equal(res.errors, 6);
  assert.equal(res.ratePct, 15);
  assert.equal(res.reasons.length, 1, 'variantes de la misma frase se agrupan');
  assert.equal(res.reasons[0].veces, 6);
  assert.deepEqual(res.together, [{ key: 'conocimientoProcesos.gestionDeRetencion', label: 'Gestión de retención', veces: 6 }]);
  const saludo = p.criteria.find((c) => c.key === 'errorNoCritico.saludoInicial')!;
  assert.equal(saludo.errors, 0);
  assert.deepEqual(saludo.reasons, [], 'solo se guardan motivos de errores');
  assert.ok(rarelyFailed(p).some((c) => c.key === 'errorNoCritico.saludoInicial'));
  assert.ok(!rarelyFailed(p).some((c) => c.key === 'errorNoCritico.sla'));
});

test('el texto para la IA explica cómo decide Calidad y no filtra datos personales', () => {
  const block = renderHumanProfileBlock(computeHumanProfile(rows()), 20);
  assert.match(block, /40 auditorías/);
  assert.match(block, /75% de los chats no tuvo ningún error/);
  assert.match(block, /prácticamente nunca marca como error: .*Saludo inicial \(0 de 40\)/);
  assert.match(block, /Resolución \(PEC\): 6 de 40 \(15%\)/);
  assert.match(block, /"8 minutos"/);
  assert.match(block, /Cuando Calidad marcó Resolución como PEC \(6 veces\), en el mismo chat también marcó: .*6 veces/);
  assert.match(block, /no cambia las reglas/);
  assert.doesNotMatch(block, /30123456/);
  assert.doesNotMatch(block, /nunca marca como error: [^\n]*Maltrato/, 'a los PEC no se les pide ser más permisiva');
  assert.equal(renderHumanProfileBlock(computeHumanProfile(rows().slice(0, 10)), 20), '', 'con pocas auditorías no se usa');
});

test('ajuste: baja a advertencia solo errores sin evidencia firme, en criterios que Calidad casi nunca marca, nunca en PEC', () => {
  const p = computeHumanProfile(rows());
  const audit: any = {
    profesionalismo: { maltratoAlCliente: { status: 'Incorrecto', observacion: 'tono' } }, // PEC: no se toca
    errorNoCritico: {
      saludoInicial: { status: 'Incorrecto', severity: 'FALLO', observacion: 'No se presentó con nombre' },
      despedida: { status: 'Incorrecto', severity: 'FALLO', observacion: 'No despidió' },
      resumen: { status: 'Incorrecto', severity: 'FALLO', observacion: 'Sin resumen' },
      sla: { status: 'Tiempo primer respuesta (incorrecta)', observacion: '9 min' } // Calidad sí lo marca: no se toca
    }
  };
  const ev = new Map<string, { estado: string; confianza: string | null }>([
    ['profesionalismo.maltratoAlCliente', { estado: 'sin_evidencia', confianza: 'baja' }],
    ['errorNoCritico.saludoInicial', { estado: 'verificada', confianza: 'media' }],
    ['errorNoCritico.despedida', { estado: 'omision', confianza: 'alta' }], // firme: se respeta
    ['errorNoCritico.resumen', { estado: 'no_encontrada', confianza: 'alta' }], // cita inventada
    ['errorNoCritico.sla', { estado: 'sin_evidencia', confianza: 'baja' }]
  ]);
  const adj = applyHumanPrior(audit, p, ev, 20);
  assert.deepEqual(adj.map((a) => a.criterio).sort(), ['errorNoCritico.resumen', 'errorNoCritico.saludoInicial']);
  assert.equal(audit.errorNoCritico.saludoInicial.status, 'Correcto');
  assert.equal(audit.errorNoCritico.saludoInicial.severity, 'ADVERTENCIA');
  assert.match(audit.errorNoCritico.saludoInicial.observacion, /^\[Advertencia - Sin descuento\] \(Ajustado al criterio de Calidad\) No se presentó/);
  assert.match(adj.find((a) => a.criterio === 'errorNoCritico.resumen')!.motivo, /cita que no aparece en el chat/);
  assert.equal(audit.errorNoCritico.despedida.status, 'Incorrecto');
  assert.equal(audit.profesionalismo.maltratoAlCliente.status, 'Incorrecto');
  assert.equal(audit.errorNoCritico.sla.status, 'Tiempo primer respuesta (incorrecta)');
  assert.deepEqual(applyHumanPrior(audit, computeHumanProfile(rows().slice(0, 10)), ev, 20), [], 'sin suficientes auditorías no ajusta');
});
