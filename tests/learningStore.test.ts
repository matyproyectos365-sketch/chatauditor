// Pruebas contra un PostgreSQL real (variables SQL_HOST, SQL_USER, SQL_DB_NAME, PGPORT).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { hasDb, makeAudit } from './helpers.ts';
import * as store from '../src/db/learningStore.ts';
import { extractCriteriaObservations, extractCriteriaStatuses } from '../src/utils/learningFeedback.ts';

const skip = !hasDb() && 'Sin PostgreSQL configurado (SQL_HOST/SQL_DB_NAME)';
const newPool = () =>
  new Pool({ host: process.env.SQL_HOST, user: process.env.SQL_USER, password: process.env.SQL_PASSWORD, database: process.env.SQL_DB_NAME });
let pool: Pool;

before(async () => {
  if (skip) return;
  pool = newPool();
  store.setLearningPool(pool);
  await pool.query('DROP TABLE IF EXISTS learning_entry_versions, learning_entries, learning_cases, learning_eval_runs, ai_audit_outputs CASCADE');
  delete process.env.LEARNING_REQUIRE_SECOND_APPROVER;
  process.env.LEARNING_TEST_SPLIT_PCT = '0'; // todos a entrenamiento salvo que la prueba lo cambie
});
after(async () => {
  if (!skip) await pool.end();
});

const CHAT = 'Cliente: quiero dar de baja Clarín.com porque aumentó y no puedo pagarlo. Operador: te ofrezco 50% de descuento por 6 meses. Cliente: dale. Operador: listo, quedó cargado.';

async function aiAudit(overrides: Record<string, string> = {}, chat = CHAT) {
  const a = makeAudit(overrides);
  const auditRef = randomUUID();
  await store.saveAiAuditOutput({
    auditRef,
    chatTranscript: chat + ' Mi DNI es 30111222.',
    canal: 'WhatsApp IN',
    formulario: 'BOT - Solicitud de baja',
    criteria: extractCriteriaStatuses(a),
    rawCriteria: extractCriteriaStatuses(a),
    observaciones: extractCriteriaObservations(a),
    score: 1,
    pec: false,
    dictamen: 'Aprobado',
    learningUsed: [],
    createdBy: 'ia'
  });
  return { auditRef, statuses: extractCriteriaStatuses(a) };
}

const reviewsFrom = (statuses: Record<string, string>, changes: Record<string, any>) =>
  Object.fromEntries(Object.entries(statuses).map(([k, s]) => [k, changes[k] ? changes[k] : { status: s }]));

test('1-4. guarda una corrección por criterio, sin tocar los demás, y enmascara datos personales', { skip }, async () => {
  const { auditRef, statuses } = await aiAudit();
  const res = await store.createCaseFromReview({
    auditRef,
    reviews: reviewsFrom(statuses, {
      'conocimientoProducto.precioDeProducto': { status: 'Incorrecto', justificacion: 'No informó el precio final. DNI 30111222', evidencia: 'te ofrezco 50%' }
    }),
    actor: 'auditor@x.com'
  });
  assert.equal(res.entries.length, 1);
  const e = res.entries[0];
  assert.equal(e.criterio, 'conocimientoProducto.precioDeProducto');
  assert.equal(e.geminiStatus, 'Correcto');
  assert.equal(e.auditorStatus, 'Incorrecto');
  assert.equal(e.estado, 'pendiente');
  assert.equal(e.version, 1);
  assert.doesNotMatch(e.justificacion, /30111222/);
  assert.doesNotMatch(res.case.chatTranscript, /30111222/);
  // El caso guarda la referencia completa: el resto de los criterios sigue como estaba.
  assert.equal(res.case.referenceCriteria['errorNoCritico.saludoInicial'], 'Correcto');
  assert.equal(res.case.referenceCriteria['conocimientoProducto.precioDeProducto'], 'Incorrecto');
  const fromDb = await store.getEntry(e.id);
  assert.equal(fromDb?.justificacion, e.justificacion);
});

test('validaciones: justificación obligatoria, estado válido, criterio conocido, sin excepción en PEC, sin duplicados', { skip }, async () => {
  const a = await aiAudit();
  await assert.rejects(
    store.createCaseFromReview({ auditRef: a.auditRef, reviews: reviewsFrom(a.statuses, { 'errorNoCritico.resumen': { status: 'Incorrecto' } }), actor: 'x' }),
    /justificación/
  );
  await assert.rejects(
    store.createCaseFromReview({ auditRef: a.auditRef, reviews: reviewsFrom(a.statuses, { 'errorNoCritico.resumen': { status: 'Quizás', justificacion: 'x' } }), actor: 'x' }),
    /no válido/
  );
  await assert.rejects(
    store.createCaseFromReview({ auditRef: a.auditRef, reviews: { ...reviewsFrom(a.statuses, {}), 'inventado.x': { status: 'Correcto' } }, actor: 'x' }),
    /desconocido/
  );
  await assert.rejects(
    store.createCaseFromReview({
      auditRef: a.auditRef,
      reviews: reviewsFrom(a.statuses, { 'errorCritico.resolucion': { status: 'Correcto', justificacion: 'x', excepcionAutorizada: true } }),
      actor: 'x'
    }),
    /excepción autorizada sobre un criterio PEC/
  );
  await assert.rejects(
    store.createCaseFromReview({ auditRef: 'no-existe', reviews: {}, actor: 'x' }),
    /respuesta original de la IA/
  );
  await store.createCaseFromReview({ auditRef: a.auditRef, reviews: reviewsFrom(a.statuses, {}), actor: 'x' });
  await assert.rejects(store.createCaseFromReview({ auditRef: a.auditRef, reviews: reviewsFrom(a.statuses, {}), actor: 'x' }), /ya fue enviada/);
});

test('5. aprobación y rechazo: solo los aprobados se usan; rechazar exige motivo', { skip }, async () => {
  const { auditRef, statuses } = await aiAudit();
  const { entries } = await store.createCaseFromReview({
    auditRef,
    reviews: reviewsFrom(statuses, {
      'errorNoCritico.resumen': { status: 'Incorrecto', justificacion: 'No resumió la gestión.' },
      'errorNoCritico.despedida': { status: 'Incorrecto', justificacion: 'No se despidió.' }
    }),
    actor: 'auditor@x.com'
  });
  assert.equal(entries.length, 2);
  const [a, b] = entries;
  let approved = await store.listApprovedEntries();
  assert.ok(!approved.some((x) => x.id === a.id));
  const ap = await store.decideEntry(a.id, 'aprobar', 'super@x.com');
  assert.equal(ap.estado, 'aprobado');
  assert.equal(ap.decidedBy, 'super@x.com');
  await assert.rejects(store.decideEntry(b.id, 'rechazar', 'super@x.com'), /motivo/);
  const rj = await store.decideEntry(b.id, 'rechazar', 'super@x.com', 'No aplica a este canal');
  assert.equal(rj.estado, 'rechazado');
  approved = await store.listApprovedEntries();
  assert.ok(approved.some((x) => x.id === a.id));
  assert.ok(!approved.some((x) => x.id === b.id));
  const des = await store.decideEntry(a.id, 'desactivar', 'super@x.com');
  assert.equal(des.estado, 'desactivado');
  assert.ok(!(await store.listApprovedEntries()).some((x) => x.id === a.id));
});

test('segundo aprobador obligatorio si LEARNING_REQUIRE_SECOND_APPROVER=true', { skip }, async () => {
  const { auditRef, statuses } = await aiAudit();
  const { entries } = await store.createCaseFromReview({
    auditRef,
    reviews: reviewsFrom(statuses, { 'errorNoCritico.sla': { status: 'Incorrecto (>3 min)', justificacion: 'Tardó 6 minutos.' } }),
    actor: 'sup@x.com'
  });
  process.env.LEARNING_REQUIRE_SECOND_APPROVER = 'true';
  try {
    await assert.rejects(store.decideEntry(entries[0].id, 'aprobar', 'sup@x.com'), /otra persona/);
    assert.equal((await store.decideEntry(entries[0].id, 'aprobar', 'otro@x.com')).estado, 'aprobado');
  } finally {
    delete process.env.LEARNING_REQUIRE_SECOND_APPROVER;
  }
});

test('contradicciones: un caso parecido con la decisión contraria va a "en observación"', { skip }, async () => {
  const chat = 'Cliente: el diario papel no llega hace una semana, el canillita no hace el reparto. Operador: lamento, genero el reclamo de entrega.';
  const first = await aiAudit({}, chat);
  const r1 = await store.createCaseFromReview({
    auditRef: first.auditRef,
    reviews: reviewsFrom(first.statuses, { 'errorCritico.registroEnSistemas': { status: 'Incorrecto', justificacion: 'No registró el reclamo de entrega en CRM.' } }),
    actor: 'a@x.com'
  });
  await store.decideEntry(r1.entries[0].id, 'aprobar', 's@x.com');
  // Segundo caso igual, IA dijo Incorrecto y el auditor lo pasa a Correcto (decisión contraria).
  const second = await aiAudit({ 'errorCritico.registroEnSistemas': 'Incorrecto' }, chat);
  const r2 = await store.createCaseFromReview({
    auditRef: second.auditRef,
    reviews: reviewsFrom(second.statuses, { 'errorCritico.registroEnSistemas': { status: 'Correcto', justificacion: 'Sí registró el reclamo de entrega en CRM.' } }),
    actor: 'b@x.com'
  });
  assert.equal(r2.entries[0].estado, 'observacion');
  assert.deepEqual(r2.entries[0].conflictoCon, [r1.entries[0].id]);
  await assert.rejects(store.decideEntry(r2.entries[0].id, 'aprobar', 's@x.com'), /contradice/);
  const ok = await store.decideEntry(r2.entries[0].id, 'aprobar', 's@x.com', 'El CRM muestra el reclamo cargado');
  assert.equal(ok.estado, 'aprobado');
});

test('10. versiones: editar crea versión y vuelve a pendiente; revertir no borra historial; comparar', { skip }, async () => {
  const { auditRef, statuses } = await aiAudit();
  const { entries } = await store.createCaseFromReview({
    auditRef,
    reviews: reviewsFrom(statuses, { 'profesionalismo.ortografia': { status: 'Incorrecto', justificacion: 'Errores de ortografía reiterados.' } }),
    actor: 'a@x.com'
  });
  const id = entries[0].id;
  await store.decideEntry(id, 'aprobar', 's@x.com'); // v2
  const edited = await store.updateEntry(id, { justificacion: 'Texto cambiado por error' }, 's2@x.com'); // v3
  assert.equal(edited.version, 3);
  assert.equal(edited.estado, 'pendiente');
  const reverted = await store.revertEntry(id, 2, 's@x.com'); // v4
  assert.equal(reverted.version, 4);
  assert.equal(reverted.estado, 'aprobado');
  assert.equal(reverted.justificacion, 'Errores de ortografía reiterados.');
  const versions = await store.listVersions(id);
  assert.deepEqual(versions.map((v) => v.action), ['crear', 'aprobar', 'editar', 'revertir']);
  assert.deepEqual(versions.map((v) => v.actor), ['a@x.com', 's@x.com', 's2@x.com', 's@x.com']);
  const diff = store.diffSnapshots(versions[1].snapshot, versions[2].snapshot).map((d) => d.campo);
  assert.deepEqual(diff.sort(), ['estado', 'justificacion']);
});

test('separación entrenamiento/prueba: lo aprobado del grupo de prueba nunca se usa para entrenar', { skip }, async () => {
  const { auditRef, statuses } = await aiAudit();
  const { entries, case: c } = await store.createCaseFromReview({
    auditRef,
    reviews: reviewsFrom(statuses, { 'errorNoCritico.saludoInicial': { status: 'Incorrecto', justificacion: 'No saludó.' } }),
    actor: 'a@x.com'
  });
  await store.decideEntry(entries[0].id, 'aprobar', 's@x.com');
  assert.ok((await store.listApprovedEntries()).some((e) => e.id === entries[0].id));
  await store.setCaseSplit(c.id, 'prueba');
  assert.ok(!(await store.listApprovedEntries()).some((e) => e.id === entries[0].id));
  assert.equal(store.assignSplit('abc', 0), 'entrenamiento');
  assert.equal(store.assignSplit('abc', 100 as any), 'prueba');
});

test('sugerencias de errores repetidos: se crean pendientes y no se duplican', { skip }, async () => {
  const pattern = {
    patternKey: 'k1', criterio: 'errorNoCritico.resumen', label: 'Resumen', canal: 'WhatsApp IN', geminiStatus: 'Correcto',
    auditorStatus: 'Incorrecto', kind: 'error_no_detectado' as const, count: 3, entryIds: ['a', 'b', 'c']
  };
  const created = await store.createSuggestions([pattern], 'sistema');
  assert.equal(created.length, 1);
  assert.equal(created[0].estado, 'pendiente');
  assert.equal(created[0].origen, 'sugerencia_sistema');
  assert.equal((await store.createSuggestions([pattern], 'sistema')).length, 0);
});

test('3. persistencia: los datos siguen ahí con una conexión nueva (simula reinicio del servidor)', { skip }, async () => {
  const before = await store.listEntries();
  await pool.end();
  pool = newPool();
  store.setLearningPool(pool);
  const after = await store.listEntries();
  assert.equal(after.length, before.length);
  assert.ok(after.length > 0);
  const versions = await store.listVersions(after[0].id);
  assert.ok(versions.length >= 1);
});
