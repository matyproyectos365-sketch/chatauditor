// Revisión de TODAS las rutas /api del servidor contra la matriz de permisos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requiredPermission } from '../src/middleware/routePermissions.ts';
import { hasPermission, type Role } from '../src/auth/roles.ts';

const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const sources = read('../server.ts') + '\n' + read('../server/learningRoutes.ts');
const routes = Array.from(sources.matchAll(/app\.(get|post|put|patch|delete)\(\s*["'`](\/api\/[^"'`]+)["'`]/g)).map((m) => ({
  method: m[1].toUpperCase(),
  path: m[2].replace(/^\/api/, '').replace(/:[A-Za-z]+/g, 'x')
}));

test('se encontraron las rutas del servidor', () => {
  assert.ok(routes.length >= 50, `solo ${routes.length} rutas`);
});

// Permiso esperado de cada ruta (la tabla es la política; si se agrega una ruta sin decidir, la prueba falla).
const EXPECTED: Record<string, string> = {
  'GET /health': 'ver', 'GET /me': 'ver',
  'POST /auth/login': 'ver', 'POST /auth/logout': 'ver', 'POST /auth/change-password': 'ver',
  'POST /admin/users/x/reset-password': 'usuarios',
  'GET /admin/users': 'usuarios', 'POST /admin/users': 'usuarios', 'PATCH /admin/users/x': 'usuarios', 'DELETE /admin/users/x': 'usuarios',
  'GET /llm/status': 'ver', 'GET /integrations/status': 'ver', 'POST /integrations/fetch-context': 'auditar',
  'GET /knowledge-backup': 'entrenar', 'POST /knowledge-backup': 'entrenar',
  'GET /training-examples': 'entrenar', 'POST /training-examples': 'entrenar',
  'POST /extract-chat/start': 'auditar', 'GET /extract-chat/status/x': 'auditar', 'POST /extract-chat': 'auditar',
  'POST /audit/start': 'auditar', 'GET /audit/status/x': 'auditar', 'POST /audit': 'auditar',
  'GET /autonomous/status': 'ver', 'GET /budget/status': 'ver',
  'POST /autonomous/configure': 'motor', 'POST /autonomous/reset-today': 'motor', 'POST /autonomous/start': 'motor', 'POST /autonomous/run': 'motor',
  'POST /db/bootstrap': 'ver', 'GET /db/audits': 'ver', 'GET /db/audits/x': 'ver', 'POST /db/audits': 'auditar',
  'GET /db/training-examples': 'entrenar', 'POST /db/training-examples': 'entrenar',
  'PUT /db/settings': 'auditar', 'POST /db/knowledge-backup': 'entrenar', 'PUT /db/churn-overrides': 'auditar',
  'POST /db/autonomous-run': 'motor', 'POST /db/spend': 'auditar',
  'GET /learning/entries': 'auditar', 'GET /learning/entries/x': 'auditar', 'GET /learning/entries/x/versions': 'auditar',
  'GET /learning/entries/x/compare': 'auditar', 'PATCH /learning/entries/x': 'entrenar',
  'POST /learning/entries/x/decision': 'entrenar', 'POST /learning/entries/x/revert': 'entrenar',
  'POST /learning/cases': 'auditar', 'GET /learning/cases': 'auditar', 'PATCH /learning/cases/x/split': 'entrenar',
  'GET /learning/stats': 'auditar', 'POST /learning/suggestions/generate': 'entrenar', 'GET /learning/usage/x': 'auditar',
  'GET /learning/eval/runs': 'auditar', 'POST /learning/eval/run': 'entrenar', 'GET /learning/calibration': 'auditar', 'GET /learning/human-profile': 'auditar',
  'POST /learning/imports': 'entrenar', 'GET /learning/imports': 'auditar', 'DELETE /learning/imports/x': 'entrenar', 'POST /learning/imports/process': 'entrenar'
};

test('cada ruta /api tiene el permiso esperado (ninguna queda sin decidir)', () => {
  const problems: string[] = [];
  for (const r of routes) {
    const key = `${r.method} ${r.path}`;
    if (!(key in EXPECTED)) problems.push(`Ruta sin política: ${key}`);
    else if (requiredPermission(r.method, r.path) !== EXPECTED[key]) {
      problems.push(`${key}: exige "${requiredPermission(r.method, r.path)}", se esperaba "${EXPECTED[key]}"`);
    }
  }
  assert.deepEqual(problems, []);
});

test('/api/health y /api/auth/login son las únicas rutas declaradas antes del login', () => {
  const src = read('../server.ts');
  const loginAt = src.indexOf('app.use("/api", requireUser)');
  const before = src.slice(0, loginAt);
  const open = Array.from(before.matchAll(/app\.(get|post|put|patch|delete)\(\s*"\/api\/([^"]+)"/g)).map((m) => m[2]);
  assert.deepEqual(open, ['health', 'auth/login']);
  assert.ok(src.indexOf('app.use("/api", enforceRoutePermissions)') > loginAt);
});

const can = (role: Role, method: string, path: string) => hasPermission(role, requiredPermission(method, path));

test('matriz de roles: lector, auditor, supervisor, admin', () => {
  // Lector: solo ver reportes.
  assert.equal(can('lector', 'GET', '/db/audits'), true);
  assert.equal(can('lector', 'POST', '/audit/start'), false);
  assert.equal(can('lector', 'GET', '/learning/entries'), false);
  assert.equal(can('lector', 'GET', '/training-examples'), false);
  assert.equal(can('lector', 'GET', '/knowledge-backup'), false);
  // Auditor: audita y envía correcciones, pero no aprueba ni entrena.
  assert.equal(can('auditor', 'POST', '/audit/start'), true);
  assert.equal(can('auditor', 'POST', '/learning/cases'), true);
  assert.equal(can('auditor', 'POST', '/learning/entries/x/decision'), false);
  assert.equal(can('auditor', 'PATCH', '/learning/entries/x'), false);
  assert.equal(can('auditor', 'POST', '/learning/eval/run'), false);
  assert.equal(can('auditor', 'POST', '/training-examples'), false);
  assert.equal(can('auditor', 'POST', '/autonomous/run'), false);
  // Supervisor: entrena y aprueba, no gestiona usuarios.
  assert.equal(can('supervisor', 'POST', '/learning/entries/x/decision'), true);
  assert.equal(can('supervisor', 'POST', '/learning/entries/x/revert'), true);
  assert.equal(can('supervisor', 'GET', '/admin/users'), false);
  // Admin y superusuario: todo.
  assert.equal(can('admin', 'GET', '/admin/users'), true);
  assert.equal(can('superadmin', 'POST', '/learning/eval/run'), true);
});

test('el servidor ignora glosario/promos/rigidez del navegador si no se puede entrenar', () => {
  const src = read('../server.ts');
  assert.match(src, /sanitizeKeywordRigidityConfig\(canTrain \? keywordRules : null\)/);
  assert.match(src, /canTrain && customGlossaryText/);
  assert.match(src, /canTrain && customPromosText/);
  assert.match(src, /canTrainRole && typeof body\.glossaryText === "string"/);
});
