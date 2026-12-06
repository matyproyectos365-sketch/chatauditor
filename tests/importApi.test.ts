// Importación de la planilla de Calidad por HTTP, con PostgreSQL real.
// La IA se reemplaza por un doble de prueba (no hay GEMINI_API_KEY acá): guarda una
// "respuesta de la IA" fija, igual que lo haría el pipeline real, para poder comprobar
// la comparación contra Calidad. Rutas, permisos, validación y base son los reales.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { Pool } from 'pg';
import { hasDb } from './helpers.ts';
import * as store from '../src/db/learningStore.ts';
import { enforceRoutePermissions } from '../src/middleware/routePermissions.ts';
import { registerLearningRoutes } from '../server/learningRoutes.ts';
import { AUDIT_CRITERIA } from '../src/utils/learningFeedback.ts';
import { CALIDAD_HEADER, buildXlsx, calidadRow } from './sheetFixture.ts';

const skip = !hasDb() && 'Sin PostgreSQL configurado';
let pool: Pool;
let server: any;
let base = '';
const flags = { ai: true, botmaker: false };
const auditCalls: any[] = [];

// Doble de la IA: dice "Correcto" en todo salvo Saludo inicial (Incorrecto).
async function fakeAudit(body: any) {
  auditCalls.push(body);
  const transcript = body.chatTranscript || '';
  if (!transcript) throw new Error('Se requiere el texto del chat/mail, un archivo PDF/imagen/EML de la conversación o datos de Botmaker.');
  const criteria = Object.fromEntries(AUDIT_CRITERIA.map((c) => [c.key, c.key === 'errorCritico.gestionRelacionada' ? 'N/A' : 'Correcto']));
  criteria['errorNoCritico.saludoInicial'] = 'Incorrecto';
  const auditRef = randomUUID();
  await store.saveAiAuditOutput({
    auditRef, chatTranscript: transcript, canal: body.metadata?.canalAuditado || '', formulario: 'F', criteria, rawCriteria: null,
    observaciones: {}, score: 0.95, pec: false, dictamen: 'Aprobado', learningUsed: [], createdBy: 'ia'
  });
  return { auditRef };
}

before(async () => {
  if (skip) return;
  pool = new Pool({ host: process.env.SQL_HOST, user: process.env.SQL_USER, password: process.env.SQL_PASSWORD, database: process.env.SQL_DB_NAME });
  store.setLearningPool(pool);
  await pool.query('DROP TABLE IF EXISTS learning_imports, learning_entry_versions, learning_entries, learning_cases, learning_eval_runs, ai_audit_outputs CASCADE');
  process.env.LEARNING_TEST_SPLIT_PCT = '0';
  const app = express();
  app.use(express.json({ limit: '30mb' }));
  app.use('/api', (req: any, res, next) => {
    const role = req.header('x-test-role');
    if (!role) return res.status(401).json({ error: 'sin sesión' });
    req.role = role;
    req.user = { email: `${role}1`, uid: role };
    next();
  });
  app.use('/api', enforceRoutePermissions);
  registerLearningRoutes(app, { runAudit: fakeAudit, aiAvailable: () => flags.ai, botmakerAvailable: () => flags.botmaker });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  server.close();
  await pool.end();
});

const call = async (method: string, path: string, role: string, body?: unknown) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-test-role': role },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const upload = (role: string, rows: any[][], fileName = 'casos.xlsx') =>
  call('POST', '/api/learning/imports', role, { fileName, dataBase64: Buffer.from(buildXlsx(rows)).toString('base64') });

async function waitJob() {
  for (let i = 0; i < 100; i++) {
    const s = await call('GET', '/api/learning/imports', 'auditor');
    if (!s.data.job.running) return s.data;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('el proceso no terminó');
}

test('importar planilla: permisos, conteo, rechazos explicados y links ya importados', { skip }, async () => {
  const rows = [
    CALIDAD_HEADER,
    calidadRow('https://go.botmaker.com/#/chats/L1', { RESOLUCIÓN: 'Incorrecto', 'RESOLUCIÓN:obs': 'No gestionó la baja' }),
    calidadRow('https://go.botmaker.com/#/chats/L2'),
    calidadRow('https://go.botmaker.com/#/chats/L2'),
    calidadRow('sin-link')
  ];
  assert.equal((await upload('lector', rows)).status, 403);
  assert.equal((await upload('auditor', rows)).status, 403);
  const r = await upload('supervisor', rows);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.totalDataRows, 4);
  assert.equal(r.data.imported, 2);
  assert.deepEqual(r.data.rejected.map((x: any) => x.rowNumber), [4, 5]);
  assert.equal(r.data.aiConfigured, true);
  assert.equal(r.data.botmakerConfigured, false);

  const again = await upload('supervisor', rows);
  assert.equal(again.data.imported, 0);
  assert.deepEqual(again.data.alreadyImported.map((x: any) => x.rowNumber), [2, 3]);

  const bad = await call('POST', '/api/learning/imports', 'supervisor', { fileName: 'x.xlsx', dataBase64: Buffer.from('hola').toString('base64') });
  assert.equal(bad.status, 400);

  const list = await call('GET', '/api/learning/imports', 'auditor');
  assert.equal(list.status, 200);
  assert.equal(list.data.summary.pendiente, 2);
  assert.ok(list.data.rows.every((x: any) => !x.meta.dni || x.meta.dni.startsWith('***')), 'DNI enmascarado en la lista');
  assert.ok(list.data.rows.every((x: any) => !('transcript' in x)), 'no devuelve el texto del chat');
});

test('procesar: sin IA no corre; sin Botmaker ni columna Chat queda "sin chat" con el motivo', { skip }, async () => {
  flags.ai = false;
  assert.equal((await call('POST', '/api/learning/imports/process', 'supervisor', {})).status, 400);
  flags.ai = true;
  assert.equal((await call('POST', '/api/learning/imports/process', 'auditor', {})).status, 403);
  const start = await call('POST', '/api/learning/imports/process', 'supervisor', { max: 10 });
  assert.equal(start.status, 202);
  const done = await waitJob();
  assert.equal(done.summary.sin_chat, 2, JSON.stringify(done.summary) + JSON.stringify(start.data));
  assert.match(done.rows[0].error, /BOTMAKER_ACCESS_TOKEN/);
  assert.equal(auditCalls.length, 0, 'no se gastó una auditoría de IA sin chat');
});

test('procesar con Botmaker: audita con el link y la metadata; si Botmaker no devuelve el chat queda "sin chat"', { skip }, async () => {
  flags.botmaker = true;
  const start = await call('POST', '/api/learning/imports/process', 'supervisor', { max: 10, reintentar: true });
  assert.equal(start.status, 202);
  const done = await waitJob();
  assert.equal(auditCalls.length, 2);
  assert.equal(auditCalls[0].autoFetchIntegrations, true);
  assert.match(auditCalls[0].metadata.linkConversacion, /chats\/L[12]/);
  assert.equal(auditCalls[0].metadata.canalAuditado, 'WhatsApp IN');
  assert.equal(done.summary.sin_chat, 2); // el doble no trae chat de Botmaker
  flags.botmaker = false;
});

test('procesar con columna Chat: crea el caso IA vs. Calidad y las correcciones pendientes; alimenta la calibración', { skip }, async () => {
  auditCalls.length = 0;
  const chat = '[10:00] Cliente: quiero la baja\n[10:01] Operador: hola, te ofrezco 50%';
  const header = [...CALIDAD_HEADER, 'Chat'];
  const r = await upload('supervisor', [
    header,
    calidadRow('https://go.botmaker.com/#/chats/C1', { RESOLUCIÓN: 'Incorrecto', 'RESOLUCIÓN:obs': 'No gestionó la baja' }, { chat }),
    calidadRow('https://go.botmaker.com/#/chats/C2', {}, { chat })
  ]);
  assert.equal(r.data.imported, 2);
  assert.equal(r.data.withTranscript, 2);
  await call('POST', '/api/learning/imports/process', 'supervisor', { max: 10 });
  const done = await waitJob();
  assert.equal(done.summary.procesado, 2);
  assert.equal(auditCalls[0].chatTranscript, chat);

  const cases = await store.listCases();
  const c1 = cases.find((c) => c.chatTranscript === chat && c.referenceCriteria['errorCritico.resolucion'] === 'Incorrecto')!;
  assert.ok(c1, 'caso creado con la referencia de Calidad');
  assert.equal(c1.geminiCriteria['errorNoCritico.saludoInicial'], 'Incorrecto'); // lo que dijo la IA
  assert.equal(c1.referenceCriteria['errorNoCritico.saludoInicial'], 'Correcto'); // lo que dijo Calidad
  assert.equal(c1.referencePec, true);
  assert.equal(c1.formulario, 'Planilla de Calidad');

  const entries = await store.listEntries();
  const ofC1 = entries.filter((e) => e.caseId === c1.id);
  assert.deepEqual(ofC1.map((e) => e.criterio).sort(), ['errorCritico.resolucion', 'errorNoCritico.saludoInicial']);
  assert.ok(ofC1.every((e) => e.estado === 'pendiente'), 'las correcciones esperan aprobación');
  assert.equal(ofC1.find((e) => e.criterio === 'errorCritico.resolucion')!.justificacion, 'No gestionó la baja');
  assert.match(ofC1.find((e) => e.criterio === 'errorNoCritico.saludoInicial')!.justificacion, /importada desde planilla/);

  const cal = await call('GET', '/api/learning/calibration', 'auditor');
  const saludo = cal.data.calibration.criteria.find((c: any) => c.key === 'errorNoCritico.saludoInicial');
  assert.equal(saludo.fp, 2, 'la calibración ya cuenta los casos importados');

  // Una fila procesada no se puede borrar; una pendiente sí.
  const procesada = done.rows.find((x: any) => x.estado === 'procesado');
  assert.equal((await call('DELETE', `/api/learning/imports/${procesada.id}`, 'supervisor')).status, 404);
  const sinChat = done.rows.find((x: any) => x.estado === 'sin_chat');
  assert.equal((await call('DELETE', `/api/learning/imports/${sinChat.id}`, 'supervisor')).status, 200);
});

test('perfil de Calidad: usa las filas apenas se suben, sin contar dos veces ni usar el grupo de prueba', { skip }, async () => {
  assert.equal((await call('GET', '/api/learning/human-profile', 'lector')).status, 403);
  const r = await call('GET', '/api/learning/human-profile', 'auditor');
  assert.equal(r.status, 200);
  // Quedan 3 filas importadas (una "sin chat" y las dos procesadas); los casos de esas filas no se suman otra vez.
  assert.equal(r.data.profile.audits, 3);
  const res = r.data.profile.criteria.find((c: any) => c.key === 'errorCritico.resolucion');
  assert.ok(res.errors >= 1);
  assert.ok(res.reasons.some((x: any) => x.texto === 'No gestionó la baja'));

  // Un caso que pasa al grupo de prueba deja de alimentar el perfil.
  const c1 = (await store.listCases()).find((c) => c.referenceCriteria['errorCritico.resolucion'] === 'Incorrecto')!;
  assert.equal((await call('PATCH', `/api/learning/cases/${c1.id}/split`, 'supervisor', { split: 'prueba' })).status, 200);
  const after = await call('GET', '/api/learning/human-profile', 'auditor');
  assert.equal(after.data.profile.audits, 2);
});
