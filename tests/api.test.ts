// Prueba HTTP de la API de aprendizaje con PostgreSQL real.
// El login real (requireUser) se prueba sin sesión y con una cookie falsa. Para probar los roles
// se reemplaza SOLO la sesión por un encabezado de prueba; los permisos (enforceRoutePermissions)
// y las rutas son los reales. El login completo contra el servidor real está en e2e.test.ts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Pool } from 'pg';
import { hasDb, makeAudit } from './helpers.ts';
import * as store from '../src/db/learningStore.ts';
import { enforceRoutePermissions } from '../src/middleware/routePermissions.ts';
import { requireUser } from '../src/middleware/auth.ts';
import { registerLearningRoutes } from '../server/learningRoutes.ts';
import { selectLearningsForAudit } from '../src/learning/retrieval.ts';
import { extractCriteriaObservations, extractCriteriaStatuses } from '../src/utils/learningFeedback.ts';

const skip = !hasDb() && 'Sin PostgreSQL configurado';
let pool: Pool;
let base = '';
let server: any;
let realAuthBase = '';
let realAuthServer: any;

before(async () => {
  if (skip) return;
  pool = new Pool({ host: process.env.SQL_HOST, user: process.env.SQL_USER, database: process.env.SQL_DB_NAME });
  store.setLearningPool(pool);
  await pool.query('DROP TABLE IF EXISTS learning_entry_versions, learning_entries, learning_cases, learning_eval_runs, ai_audit_outputs CASCADE');
  process.env.LEARNING_TEST_SPLIT_PCT = '0';

  const app = express();
  app.use(express.json());
  app.use('/api', (req: any, res, next) => {
    const role = req.header('x-test-role');
    if (!role) return res.status(401).json({ error: 'sin sesión' });
    req.role = role;
    req.user = { email: req.header('x-test-email') || `${role}@x.com`, uid: role };
    next();
  });
  app.use('/api', enforceRoutePermissions);
  registerLearningRoutes(app, { runAudit: async () => ({}), aiAvailable: () => false });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const real = express();
  real.use('/api', requireUser as any);
  real.use('/api', enforceRoutePermissions);
  registerLearningRoutes(real, { runAudit: async () => ({}), aiAvailable: () => false });
  realAuthServer = real.listen(0);
  realAuthBase = `http://127.0.0.1:${(realAuthServer.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  server.close();
  realAuthServer.close();
  await pool.end();
});

const call = (method: string, path: string, role?: string, body?: unknown, b = base) =>
  fetch(b + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(role ? { 'x-test-role': role } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });

async function newAiAudit() {
  const a = makeAudit();
  const auditRef = randomUUID();
  await store.saveAiAuditOutput({
    auditRef,
    chatTranscript: 'Cliente: quiero la baja de Clarín.com, aumentó mucho. Operador: te ofrezco 50% de descuento por 6 meses.',
    canal: 'WhatsApp IN', formulario: 'BOT - Solicitud de baja', criteria: extractCriteriaStatuses(a), rawCriteria: null,
    observaciones: extractCriteriaObservations(a), score: 1, pec: false, dictamen: 'Aprobado', learningUsed: [], createdBy: 'ia'
  });
  return { auditRef, statuses: extractCriteriaStatuses(a) };
}

test('7. sin sesión o con cookie falsa: 401 (login real)', { skip }, async () => {
  const r1 = await fetch(realAuthBase + '/api/learning/entries');
  assert.equal(r1.status, 401);
  const r2 = await fetch(realAuthBase + '/api/learning/entries', { headers: { Cookie: 'auditia_session=token-falso' } });
  assert.equal(r2.status, 401);
  const r3 = await fetch(realAuthBase + '/api/learning/entries/x/decision', { method: 'POST' });
  assert.equal(r3.status, 401);
});

test('8. permisos por rol en la API de aprendizaje', { skip }, async () => {
  assert.equal((await call('GET', '/api/learning/entries', 'lector')).status, 403);
  assert.equal((await call('POST', '/api/learning/cases', 'lector', {})).status, 403);
  assert.equal((await call('GET', '/api/learning/entries', 'auditor')).status, 200);
  assert.equal((await call('POST', '/api/learning/entries/x/decision', 'auditor', { accion: 'aprobar' })).status, 403);
  assert.equal((await call('POST', '/api/learning/eval/run', 'auditor', {})).status, 403);
  assert.equal((await call('POST', '/api/learning/entries/no-existe/decision', 'supervisor', { accion: 'aprobar' })).status, 404);
});

test('validación de datos recibidos', { skip }, async () => {
  assert.equal((await call('POST', '/api/learning/cases', 'auditor', {})).status, 400);
  assert.equal((await call('POST', '/api/learning/cases', 'auditor', { auditRef: 'no-existe', reviews: {} })).status, 404);
  assert.equal((await call('POST', '/api/learning/entries/x/revert', 'supervisor', { version: 'a' })).status, 400);
});

test('flujo completo: auditor envía → supervisor aprueba → se recupera para un chat parecido → uso por auditoría', { skip }, async () => {
  const { auditRef, statuses } = await newAiAudit();
  const reviews = Object.fromEntries(Object.entries(statuses).map(([k, s]) => [k, { status: s }]));
  reviews['conocimientoProducto.precioDeProducto'] = { status: 'Incorrecto', justificacion: 'No informó precio final', evidencia: 'te ofrezco 50%' } as any;
  const created = await call('POST', '/api/learning/cases', 'auditor', { auditRef, reviews });
  assert.equal(created.status, 201);
  const { entries } = await created.json();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].createdBy, 'auditor@x.com');

  const dec = await call('POST', `/api/learning/entries/${entries[0].id}/decision`, 'supervisor', { accion: 'aprobar' });
  assert.equal(dec.status, 200);
  assert.equal((await dec.json()).entry.decidedBy, 'supervisor@x.com');

  const approved = await store.getApprovedForRetrieval();
  const r = selectLearningsForAudit(approved, {
    transcript: 'Cliente: me aumentó Clarín.com, quiero darme de baja. Operador: puedo ofrecerte 50% de descuento',
    canal: 'WhatsApp IN'
  });
  assert.equal(r.selected[0]?.entry.id, entries[0].id);

  // Uso por auditoría: se registra qué aprendizajes usó la IA.
  const usedRef = randomUUID();
  await store.saveAiAuditOutput({
    auditRef: usedRef, chatTranscript: 'x', canal: 'WhatsApp IN', formulario: 'F', criteria: {}, rawCriteria: null,
    observaciones: {}, score: 1, pec: false, dictamen: null, learningUsed: [entries[0].id], createdBy: 'auditor@x.com'
  });
  const usage = await (await call('GET', `/api/learning/usage/${usedRef}`, 'auditor')).json();
  assert.deepEqual(usage.entries.map((e: any) => e.id), [entries[0].id]);

  const stats = await (await call('GET', '/api/learning/stats?canal=WhatsApp%20IN', 'auditor')).json();
  assert.equal(stats.stats.totals.aprobado, 1);
  const filtered = await (await call('GET', '/api/learning/entries?estado=pendiente', 'auditor')).json();
  assert.equal(filtered.entries.length, 0);
});

test('9. banco de pruebas sin IA configurada: queda "pendiente", no inventa resultados', { skip }, async () => {
  const none = await call('POST', '/api/learning/eval/run', 'supervisor', { maxCases: 5 });
  assert.equal(none.status, 400); // todavía no hay casos de prueba
  const cases = await store.listCases();
  await store.setCaseSplit(cases[0].id, 'prueba');
  const res = await call('POST', '/api/learning/eval/run', 'supervisor', { maxCases: 5 });
  const body = await res.json();
  assert.equal(body.run.status, 'pendiente_sin_ia');
  assert.equal(body.run.metrics, null);
  const runs = await (await call('GET', '/api/learning/eval/runs', 'auditor')).json();
  assert.equal(runs.runs[0].status, 'pendiente_sin_ia');
});
