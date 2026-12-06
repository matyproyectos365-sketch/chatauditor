// Prueba de punta a punta con el SERVIDOR REAL (server.ts en un proceso aparte, NODE_ENV=production)
// contra PostgreSQL de prueba. Nada simulado: login real, cookies reales, permisos reales,
// y un reinicio real del proceso para comprobar que usuarios, sesiones y aprendizajes persisten.
// Lo único que no se prueba acá es Gemini (ver `npm run check:gemini`).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { hasDb, makeAudit } from './helpers.ts';
import * as store from '../src/db/learningStore.ts';
import { extractCriteriaObservations, extractCriteriaStatuses } from '../src/utils/learningFeedback.ts';

const skip = !hasDb() && 'Sin PostgreSQL configurado';
const ROOT_INITIAL = 'Inicial-de-prueba-2026';
const ROOT_FINAL = 'Clave-definitiva-2026!';
let pool: Pool;
let proc: ChildProcess | null = null;
let base = '';
let port = 0;
let logs = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, () => {
      const p = (s.address() as any).port;
      s.close(() => resolve(p));
    });
  });

async function startServer() {
  proc = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      SUPERADMIN_USERNAME: 'root',
      SUPERADMIN_INITIAL_PASSWORD: ROOT_INITIAL,
      GEMINI_API_KEY: '',
      AUTH_MAX_PER_IP: '1000'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout!.on('data', (d) => (logs += d));
  proc.stderr!.on('data', (d) => (logs += d));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return;
    } catch {
      /* todavía arrancando */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('El servidor no arrancó:\n' + logs.slice(-3000));
}

async function stopServer() {
  if (!proc) return;
  const p = proc;
  proc = null;
  await new Promise<void>((resolve) => {
    p.once('exit', () => resolve());
    p.kill('SIGTERM');
    setTimeout(() => p.kill('SIGKILL'), 5000).unref();
  });
}

before(async () => {
  if (skip) return;
  pool = new Pool({
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME
  });
  store.setLearningPool(pool);
  await pool.query('CREATE TABLE IF NOT EXISTS app_users (id serial PRIMARY KEY, email text NOT NULL UNIQUE)');
  await pool.query('DELETE FROM app_users'); // las sesiones se borran en cascada
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  await startServer();
});

after(async () => {
  if (skip) return;
  await stopServer();
  await pool.end();
});

// ---- cliente HTTP con cookie ----------------------------------------------
type Jar = { cookie: string };
const newJar = (): Jar => ({ cookie: '' });
async function call(jar: Jar | null, method: string, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.csrf !== false) headers['x-auditia'] = '1';
  if (jar?.cookie) headers.Cookie = jar.cookie;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = res.headers.get('set-cookie');
  if (jar && setCookie) jar.cookie = setCookie.split(';')[0].endsWith('=') ? '' : setCookie.split(';')[0];
  const data = await res.json().catch(() => null);
  return { status: res.status, data, setCookie };
}
async function login(username: string, password: string) {
  const jar = newJar();
  const r = await call(jar, 'POST', '/api/auth/login', { username, password });
  return { jar, ...r };
}

const state: Record<string, any> = {};

test('E2E 1. sin sesión todo da 401; login exige el encabezado anti-CSRF; datos incorrectos dan 401', { skip }, async () => {
  assert.equal((await call(null, 'GET', '/api/me')).status, 401);
  assert.equal((await call(null, 'GET', '/api/learning/entries')).status, 401);
  assert.equal((await call(null, 'GET', '/api/admin/users')).status, 401);
  assert.equal((await call(null, 'POST', '/api/auth/login', { username: 'root', password: ROOT_INITIAL }, { csrf: false })).status, 403);
  assert.equal((await login('root', 'incorrecta-123')).status, 401);
  assert.equal((await login('no-existe', ROOT_INITIAL)).status, 401);
  const bad = await call(null, 'GET', '/api/me');
  assert.equal(bad.status, 401);
});

test('E2E 2. super root creado al arrancar: entra, cookie segura, y debe cambiar la contraseña antes de usar nada', { skip }, async () => {
  const r = await login('root', ROOT_INITIAL);
  assert.equal(r.status, 200);
  assert.equal(r.data.mustChangePassword, true);
  assert.match(r.setCookie!, /HttpOnly/);
  assert.match(r.setCookie!, /SameSite=Strict/);
  assert.match(r.setCookie!, /Secure/); // NODE_ENV=production
  const jar = r.jar;
  const me = await call(jar, 'GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.role, 'superadmin');
  assert.equal(me.data.mustChangePassword, true);
  const blocked = await call(jar, 'GET', '/api/admin/users');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.mustChangePassword, true);

  assert.equal((await call(jar, 'POST', '/api/auth/change-password', { currentPassword: 'mal', newPassword: ROOT_FINAL })).status, 400);
  assert.equal((await call(jar, 'POST', '/api/auth/change-password', { currentPassword: ROOT_INITIAL, newPassword: 'corta' })).status, 400);
  assert.equal(
    (await call(jar, 'POST', '/api/auth/change-password', { currentPassword: ROOT_INITIAL, newPassword: 'root-1234567890' })).status,
    400,
    'no puede contener el usuario'
  );
  const ok = await call(jar, 'POST', '/api/auth/change-password', { currentPassword: ROOT_INITIAL, newPassword: ROOT_FINAL });
  assert.equal(ok.status, 200);
  const list = await call(jar, 'GET', '/api/admin/users');
  assert.equal(list.status, 200);
  const root = list.data.users.find((u: any) => u.username === 'root');
  assert.equal(root.role, 'superadmin');
  assert.equal(root.mustChangePassword, false);
  assert.ok(!('passwordHash' in root), 'nunca se devuelve el hash');
  state.root = jar;
  state.rootId = root.id;
});

test('E2E 3. root crea usuarios con cada rol; validaciones de alta', { skip }, async () => {
  const root = state.root as Jar;
  assert.equal((await call(root, 'POST', '/api/admin/users', { username: 'otro-root', role: 'superadmin' })).status, 403);
  assert.equal((await call(root, 'POST', '/api/admin/users', { username: 'Con Espacios', role: 'auditor' })).status, 400);
  assert.equal((await call(root, 'POST', '/api/admin/users', { username: 'x', role: 'auditor' })).status, 400);
  assert.equal((await call(root, 'POST', '/api/admin/users', { username: 'corto', role: 'auditor', password: '123' })).status, 400);

  state.pw = {} as Record<string, string>;
  for (const [username, role] of [
    ['admin1', 'admin'],
    ['super1', 'supervisor'],
    ['auditor1', 'auditor'],
    ['lector1', 'lector']
  ]) {
    const r = await call(root, 'POST', '/api/admin/users', { username, role, displayName: `Usuario ${role}` });
    assert.equal(r.status, 201, `${username}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.user.role, role);
    assert.equal(r.data.user.mustChangePassword, true);
    assert.ok(typeof r.data.temporaryPassword === 'string' && r.data.temporaryPassword.length >= 10);
    state.pw[username] = r.data.temporaryPassword;
  }
  // Contraseña temporal elegida por quien da el alta (no se devuelve).
  const chosen = await call(root, 'POST', '/api/admin/users', { username: 'legacy@empresa.com', role: 'auditor', password: 'Temporal-elegida-1' });
  assert.equal(chosen.status, 201);
  assert.equal(chosen.data.temporaryPassword, null);
  state.pw['legacy@empresa.com'] = 'Temporal-elegida-1';
  assert.equal((await call(root, 'POST', '/api/admin/users', { username: 'auditor1', role: 'lector' })).status, 409);
});

async function activate(username: string) {
  const first = await login(username, state.pw[username]);
  assert.equal(first.status, 200);
  assert.equal(first.data.mustChangePassword, true);
  const finalPw = `Propia-${randomUUID().slice(0, 8)}-2026`;
  const ch = await call(first.jar, 'POST', '/api/auth/change-password', { currentPassword: state.pw[username], newPassword: finalPw });
  assert.equal(ch.status, 200, JSON.stringify(ch.data));
  state.pw[username] = finalPw;
  return first.jar;
}

test('E2E 4. permisos reales por rol sobre HTTP', { skip }, async () => {
  const lector = await activate('lector1');
  const auditor = await activate('auditor1');
  const supervisor = await activate('super1');
  const admin = await activate('admin1');
  state.jars = { lector, auditor, supervisor, admin };

  // lector: solo ver
  assert.equal((await call(lector, 'GET', '/api/me')).data.role, 'lector');
  assert.equal((await call(lector, 'GET', '/api/learning/entries')).status, 403);
  assert.equal((await call(lector, 'POST', '/api/audit/start', {})).status, 403);
  assert.equal((await call(lector, 'GET', '/api/admin/users')).status, 403);
  // auditor: audita y envía correcciones, no decide ni entrena
  assert.equal((await call(auditor, 'GET', '/api/learning/entries')).status, 200);
  assert.equal((await call(auditor, 'POST', '/api/learning/entries/1/decision', { accion: 'aprobar' })).status, 403);
  assert.equal((await call(auditor, 'GET', '/api/training-examples')).status, 403);
  assert.equal((await call(auditor, 'POST', '/api/autonomous/run', {})).status, 403);
  assert.equal((await call(auditor, 'GET', '/api/admin/users')).status, 403);
  // supervisor: entrena, sin usuarios
  assert.equal((await call(supervisor, 'GET', '/api/training-examples')).status, 200);
  assert.equal((await call(supervisor, 'GET', '/api/admin/users')).status, 403);
  // admin: gestiona usuarios, pero no administradores ni al root
  assert.equal((await call(admin, 'GET', '/api/admin/users')).status, 200);
  assert.equal((await call(admin, 'POST', '/api/admin/users', { username: 'admin2', role: 'admin' })).status, 403);
  assert.equal((await call(admin, 'PATCH', `/api/admin/users/${state.rootId}`, { active: false })).status, 403);
  assert.equal((await call(admin, 'POST', `/api/admin/users/${state.rootId}/reset-password`, {})).status, 403);
  assert.equal((await call(admin, 'DELETE', `/api/admin/users/${state.rootId}`)).status, 403);
  const sup2 = await call(admin, 'POST', '/api/admin/users', { username: 'super2', role: 'supervisor' });
  assert.equal(sup2.status, 201);
  // nadie se modifica a sí mismo desde la pantalla de usuarios
  assert.equal((await call(state.root, 'PATCH', `/api/admin/users/${state.rootId}`, { active: false })).status, 403);
  // calibración contra Calidad: la ven quienes auditan, no los lectores
  const cal = await call(auditor, 'GET', '/api/learning/calibration');
  assert.equal(cal.status, 200);
  assert.ok(Array.isArray(cal.data.calibration.criteria) && cal.data.calibration.criteria.length === 22);
  assert.equal((await call(lector, 'GET', '/api/learning/calibration')).status, 403);
  // pedido que modifica algo sin el encabezado anti-CSRF, aun con cookie válida
  assert.equal((await call(admin, 'POST', '/api/admin/users', { username: 'csrf1', role: 'lector' }, { csrf: false })).status, 403);
});

test('E2E 5. restablecer contraseña cierra sesiones; desactivar corta el acceso al instante', { skip }, async () => {
  const { admin, auditor, lector } = state.jars as Record<string, Jar>;
  const users = (await call(admin, 'GET', '/api/admin/users')).data.users;
  const auditorRow = users.find((u: any) => u.username === 'auditor1');
  const lectorRow = users.find((u: any) => u.username === 'lector1');

  const reset = await call(admin, 'POST', `/api/admin/users/${auditorRow.id}/reset-password`, {});
  assert.equal(reset.status, 200);
  assert.ok(reset.data.temporaryPassword);
  assert.equal((await call(auditor, 'GET', '/api/me')).status, 401, 'la sesión vieja quedó cerrada');
  assert.equal((await login('auditor1', state.pw.auditor1)).status, 401, 'la contraseña vieja ya no sirve');
  state.pw.auditor1 = reset.data.temporaryPassword;
  state.jars.auditor = await activate('auditor1');

  assert.equal((await call(admin, 'PATCH', `/api/admin/users/${lectorRow.id}`, { active: false })).status, 200);
  assert.equal((await call(lector, 'GET', '/api/me')).status, 401);
  assert.equal((await login('lector1', state.pw.lector1)).status, 403);
  assert.equal((await call(admin, 'PATCH', `/api/admin/users/${lectorRow.id}`, { active: true })).status, 200);
});

test('E2E 6. bloqueo tras 5 intentos fallidos (aun con la contraseña correcta) y desbloqueo por restablecimiento', { skip }, async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login('lector1', 'equivocada-' + i)).status, 401);
  const locked = await login('lector1', state.pw.lector1);
  assert.equal(locked.status, 423);
  const users = (await call(state.root, 'GET', '/api/admin/users')).data.users;
  const row = users.find((u: any) => u.username === 'lector1');
  assert.ok(row.lockedUntil);
  const reset = await call(state.root, 'POST', `/api/admin/users/${row.id}/reset-password`, { password: 'Nueva-temporal-99' });
  assert.equal(reset.status, 200);
  assert.equal(reset.data.temporaryPassword, null);
  assert.equal((await login('lector1', 'Nueva-temporal-99')).status, 200);
});

test('E2E 7. datos guardados antes del login propio (uid de Google) pasan al usuario local con el mismo nombre', { skip }, async () => {
  await pool.query("DELETE FROM users WHERE email = 'legacy@empresa.com'");
  const { rows } = await pool.query(
    "INSERT INTO users (uid, email, display_name) VALUES ('firebase-uid-viejo', 'legacy@empresa.com', 'Legacy') RETURNING id"
  );
  const jar = await activate('legacy@empresa.com');
  const r = await call(jar, 'GET', '/api/db/audits');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const after = await pool.query("SELECT id, uid FROM users WHERE email = 'legacy@empresa.com'");
  assert.equal(after.rows.length, 1, 'no se duplicó el usuario');
  assert.equal(after.rows[0].id, rows[0].id, 'es la misma fila: conserva sus datos');
  assert.match(after.rows[0].uid, /^local:\d+$/);
});

test('E2E 8. reinicio real del servidor: sesiones, usuarios y aprendizajes siguen; el root no se pisa', { skip }, async () => {
  // Una corrección real enviada por HTTP antes del reinicio.
  const a = makeAudit();
  const auditRef = randomUUID();
  await store.saveAiAuditOutput({
    auditRef,
    chatTranscript: 'Cliente: quiero la baja. Operador: te ofrezco 50% por 6 meses.',
    canal: 'WhatsApp IN', formulario: 'BOT - Solicitud de baja', criteria: extractCriteriaStatuses(a), rawCriteria: null,
    observaciones: extractCriteriaObservations(a), score: 1, pec: false, dictamen: 'Aprobado', learningUsed: [], createdBy: 'ia'
  });
  const reviews: Record<string, any> = Object.fromEntries(Object.entries(extractCriteriaStatuses(a)).map(([k, s]) => [k, { status: s }]));
  reviews['conocimientoProducto.precioDeProducto'] = { status: 'Incorrecto', justificacion: 'No informó el precio final' };
  const sent = await call(state.jars.auditor, 'POST', '/api/learning/cases', { auditRef, reviews });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  const entryId = sent.data.entries[0].id;
  assert.equal(sent.data.entries[0].createdBy, 'auditor1');

  const pid = proc!.pid;
  await stopServer();
  assert.equal((await fetch(`${base}/api/health`).catch(() => null)), null, 'el proceso anterior está apagado');
  await startServer();
  assert.notEqual(proc!.pid, pid);

  const me = await call(state.root, 'GET', '/api/me');
  assert.equal(me.status, 200, 'la sesión del root sobrevive al reinicio');
  assert.equal(me.data.role, 'superadmin');
  assert.equal((await call(state.jars.supervisor, 'GET', `/api/learning/entries/${entryId}`)).status, 200);
  const dec = await call(state.jars.supervisor, 'POST', `/api/learning/entries/${entryId}/decision`, { accion: 'aprobar' });
  assert.equal(dec.status, 200, JSON.stringify(dec.data));
  assert.equal(dec.data.entry.decidedBy, 'super1');
  const users = (await call(state.root, 'GET', '/api/admin/users')).data.users.map((u: any) => u.username);
  for (const u of ['root', 'admin1', 'super1', 'super2', 'auditor1', 'lector1']) assert.ok(users.includes(u), u);
  // El arranque no vuelve a poner la contraseña inicial del root.
  assert.equal((await login('root', ROOT_INITIAL)).status, 401);
  assert.equal((await login('root', ROOT_FINAL)).status, 200);
});

test('E2E 9. cerrar sesión invalida la cookie en el servidor', { skip }, async () => {
  const jar = state.jars.admin as Jar;
  const stolen = jar.cookie;
  assert.equal((await call(jar, 'POST', '/api/auth/logout', {})).status, 200);
  assert.equal((await call({ cookie: stolen }, 'GET', '/api/me')).status, 401);
});
