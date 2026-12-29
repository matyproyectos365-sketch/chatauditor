// Guardado de auditorías: identificador sin choques, caché del navegador que se llena,
// reintentos al guardar y lo que guarda/devuelve Postgres.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { hasDb, makeAudit } from './helpers.ts';

// localStorage de mentira con límite de espacio (como el del navegador).
class QuotaStorage {
  data = new Map<string, string>();
  constructor(public maxChars: number) {}
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.maxChars) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}
const storage = new QuotaStorage(1_000_000_000);
(globalThis as any).localStorage = storage;

const store = await import('../src/utils/auditStorage.ts');
const sync = await import('../src/utils/auditSync.ts');

const chatA = '[10:00] Cliente: quiero la baja\n[10:01] Operador: hola, te ofrezco...';
const chatB = '[10:00] Cliente: me mudo al exterior\n[10:02] Operador: buen día...';
const audit = (chat: string, extra: Record<string, any> = {}) => ({
  ...makeAudit(),
  operadorAuditado: 'Bot - Perez Juan',
  fechaConversacion: '2026-12-20',
  horaConversacion: '10:15',
  dniCliente: '',
  linkConversacion: '',
  canalAuditado: 'WhatsApp IN',
  transcribedText: chat,
  ...extra
});

test('dos chats distintos sin DNI, mismo operador, día y hora: ya no se pisan', () => {
  store.__resetAuditMemoryForTests();
  storage.data.clear();
  store.replaceStoredAuditsCache([]);
  store.saveAuditToStorage(audit(chatA));
  const list = store.saveAuditToStorage(audit(chatB));
  assert.equal(list.length, 2);
  // El mismo chat auditado de nuevo reemplaza (no duplica).
  assert.equal(store.saveAuditToStorage(audit(chatA)).length, 2);
  // Con DNI el identificador queda como antes.
  assert.equal(store.auditEntryId(audit(chatA, { dniCliente: '123' })), 'Bot - Perez Juan|2026-12-20|10:15|123');
});

test('una auditoría guardada con el identificador viejo se reemplaza, no se duplica', () => {
  store.__resetAuditMemoryForTests();
  const legacyId = 'Bot - Perez Juan|2026-12-20|10:15|sin-dni';
  store.replaceStoredAuditsCache([
    { id: legacyId, updatedAt: '', operadorAuditado: 'Bot - Perez Juan', fechaConversacion: '2026-12-20', horaConversacion: '10:15',
      canalAuditado: 'WhatsApp IN', motivoAuditoria: '', empresaAuditora: '', auditor: '', dniCliente: '', linkConversacion: '',
      overallScore: 1, errorCritico: {} as any, fullAudit: audit(chatA) as any }
  ]);
  const same = store.saveAuditToStorage(audit(chatA, { overallScore: 0.5 }));
  assert.equal(same.length, 1);
  assert.equal(same[0].id, legacyId);
  assert.equal(same[0].overallScore, 0.5);
  // Otro chat con los mismos datos ya no pisa al viejo.
  assert.equal(store.saveAuditToStorage(audit(chatB)).length, 2);
  // Abierta desde el Ranking (storedId): se guarda sobre la misma fila aunque cambie la hora.
  const edited = store.saveAuditToStorage(audit(chatA, { storedId: legacyId, horaConversacion: '11:00' }));
  assert.equal(edited.length, 2);
  assert.equal(edited.find((e) => e.id === legacyId)!.horaConversacion, '11:00');
});

test('si el caché del navegador se llena, los tableros igual ven todas las auditorías', () => {
  store.__resetAuditMemoryForTests();
  storage.data.clear();
  store.replaceStoredAuditsCache([]);
  const bigChat = 'x'.repeat(5000);
  const oneFull = JSON.stringify(store.saveAuditToStorage(audit(bigChat))[0]).length;
  store.replaceStoredAuditsCache([]);
  // Entran las 10 sin el chat, pero no completas.
  storage.maxChars = Math.round(oneFull * 10 * 0.75);
  for (let i = 0; i < 10; i++) store.saveAuditToStorage(audit(`${bigChat}${i}`, { horaConversacion: `10:${10 + i}` }));
  assert.equal(store.loadStoredAudits().length, 10, 'la lista en memoria tiene las 10');
  // En el navegador quedó la versión liviana (sin el texto del chat).
  const cached = JSON.parse(storage.getItem('bo_chat_full_audits_v1') || '[]');
  assert.equal(cached.length, 10);
  assert.equal(cached[0].transcriptOmitted, true);
  // Si ni así entran, quedan las más recientes que entren; la memoria sigue con todas.
  storage.maxChars = Math.round(oneFull * 2);
  store.saveAuditToStorage(audit('otro chat'));
  assert.equal(store.loadStoredAudits().length, 11);
  const partial = JSON.parse(storage.getItem('bo_chat_full_audits_v1') || '[]');
  assert.ok(partial.length > 0 && partial.length < 11);
  storage.maxChars = 1_000_000_000;
});

test('una base sin auditorías no muestra los datos de ejemplo', () => {
  store.__resetAuditMemoryForTests();
  store.replaceStoredAuditsCache([]);
  assert.deepEqual(store.loadStoredAudits(), []);
});

test('guardar en la base: reintenta, y lo que falla queda en cola', async () => {
  sync.__resetAuditSyncForTests();
  const entry = { id: 'a1', operadorAuditado: 'Bot - X' } as any;
  let calls = 0;
  const flaky = async () => {
    calls++;
    return { ok: calls >= 3 } as Response;
  };
  assert.equal(await sync.syncAuditsToDb(flaky, [entry], { delays: [0, 0, 0] }), true);
  assert.equal(calls, 3);
  assert.equal(sync.pendingAuditCount(), 0);

  const down = async () => {
    throw new Error('sin red');
  };
  assert.equal(await sync.syncAuditsToDb(down as any, [entry], { delays: [0] }), false);
  assert.equal(sync.pendingAuditCount(), 1);
  sync.__resetAuditSyncForTests();
});

// ---- Postgres ----
const skip = !hasDb() && 'Sin PostgreSQL configurado';
let repo: typeof import('../src/db/repository.ts');
let userId = 0;

before(async () => {
  if (skip) return;
  const { ensureBaseSchema } = await import('../src/db/baseSchema.ts');
  await ensureBaseSchema();
  repo = await import('../src/db/repository.ts');
  const { getOrCreateUser } = await import('../src/db/users.ts');
  const u = await getOrCreateUser(`test-${randomUUID()}`, `persist-${randomUUID()}`);
  userId = u.id;
});

const summary = (id: string, chat: string, extra: Record<string, any> = {}) => ({
  id,
  updatedAt: '',
  operadorAuditado: 'Bot - Perez Juan',
  fechaConversacion: '2026-12-20',
  horaConversacion: '10:15',
  canalAuditado: 'WhatsApp IN',
  motivoAuditoria: 'Muestra calidad',
  empresaAuditora: 'Agea',
  auditor: 'Calidad Agea',
  dniCliente: '',
  linkConversacion: '',
  overallScore: 0.8,
  errorCritico: { resolucion: { status: 'Correcto', observacion: '' } } as any,
  fullAudit: audit(chat) as any,
  ...extra
});

test('Postgres: una copia sin el chat no borra el chat guardado', { skip }, async () => {
  await repo.upsertAuditForUser(userId, summary('p1', chatA) as any);
  await repo.upsertAuditForUser(userId, summary('p1', '', { overallScore: 0.4, transcriptOmitted: true }) as any);
  const got = await repo.getAuditForUser(userId, 'p1');
  assert.equal(got!.overallScore, 0.4, 'los datos nuevos se guardan');
  assert.equal(got!.fullAudit!.transcribedText, chatA, 'el chat se conserva');
  assert.equal(got!.fullAudit!.storedId, 'p1');
});

test('Postgres: se guardan más de 250 de una vez y la lista trae más de 500', { skip }, async () => {
  const many = Array.from({ length: 620 }, (_, i) => summary(`bulk-${i}`, `chat ${i}`));
  const saved = await repo.bulkUpsertAuditsForUser(userId, many as any);
  assert.equal(saved, 620);
  const list = await repo.listAuditsForUser(userId, { withTranscript: 100 });
  assert.ok(list.length >= 621, `esperaba >= 621, llegaron ${list.length}`);
  // Las más viejas vienen sin el chat (se traen al abrirlas) pero con el resto de los datos.
  const trimmed = list.filter((a) => a.transcriptOmitted);
  assert.ok(trimmed.length >= 500);
  assert.equal(trimmed[0].fullAudit!.transcribedText, '');
  assert.equal(typeof trimmed[0].overallScore, 'number');
  const full = await repo.getAuditForUser(userId, trimmed[0].id);
  assert.notEqual(full!.fullAudit!.transcribedText, '');
  assert.equal(await repo.countAuditsForUser(userId), list.length);
});

after(async () => {
  if (skip) return;
  const mod: any = await import('../src/db/index.ts');
  await mod.pool?.end?.().catch?.(() => null);
});
