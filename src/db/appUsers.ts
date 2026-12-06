import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gt, ne, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { appSessions, appUsers } from './schema.ts';
import { Role, isRole } from '../auth/roles.ts';
import { generateTemporaryPassword, hashPassword } from '../auth/password.ts';

// Usuarios de AuditIA con login propio (usuario + contraseña).
// La columna "email" guarda el NOMBRE DE USUARIO (puede ser un mail o algo como "jperez");
// se mantuvo el nombre para no romper datos ni pantallas existentes.

export interface AppUserRow {
  id: number;
  email: string;
  username: string;
  displayName: string | null;
  role: Role;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  hasPassword: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
}

const toRow = (r: typeof appUsers.$inferSelect): AppUserRow => ({
  id: r.id,
  email: r.email,
  username: r.email,
  displayName: r.displayName,
  role: isRole(r.role) ? r.role : 'lector',
  active: r.active,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
  hasPassword: Boolean(r.passwordHash),
  mustChangePassword: r.mustChangePassword,
  lockedUntil: r.lockedUntil && r.lockedUntil.getTime() > Date.now() ? r.lockedUntil.toISOString() : null
});

export const normalizeEmail = (email: unknown): string =>
  String(email || '').trim().toLowerCase();
export const normalizeUsername = normalizeEmail;

let tableReady: Promise<void> | null = null;

/** Crea/actualiza las tablas si hace falta (no hace falta correr drizzle-kit para esto). */
export function ensureAppUsersTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS app_users (
          id serial PRIMARY KEY,
          email text NOT NULL UNIQUE,
          display_name text,
          role text NOT NULL DEFAULT 'lector',
          active boolean NOT NULL DEFAULT true,
          created_by text,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now(),
          last_login_at timestamp
        )`);
      await db.execute(sql`ALTER TABLE app_users
          ADD COLUMN IF NOT EXISTS password_hash text,
          ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
          ADD COLUMN IF NOT EXISTS failed_attempts integer NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS locked_until timestamp`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS app_sessions (
          id serial PRIMARY KEY,
          token_hash text NOT NULL UNIQUE,
          user_id integer NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          created_at timestamp NOT NULL DEFAULT now(),
          expires_at timestamp NOT NULL,
          last_seen_at timestamp NOT NULL DEFAULT now(),
          ip text,
          user_agent text
        )`);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS app_sessions_user_idx ON app_sessions(user_id)`);
    })().catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

/** Solo para pruebas: vuelve a crear las tablas en la próxima llamada. */
export function resetAppUsersTableCache(): void {
  tableReady = null;
}

export async function listAppUsers(): Promise<AppUserRow[]> {
  await ensureAppUsersTable();
  const rows = await db.select().from(appUsers).orderBy(asc(appUsers.email));
  return rows.map(toRow);
}

export async function findAppUserByEmail(email: string): Promise<AppUserRow | null> {
  await ensureAppUsersTable();
  const rows = await db.select().from(appUsers).where(eq(appUsers.email, normalizeEmail(email))).limit(1);
  return rows[0] ? toRow(rows[0]) : null;
}
export const findAppUserByUsername = findAppUserByEmail;

export async function findAppUserById(id: number): Promise<AppUserRow | null> {
  await ensureAppUsersTable();
  const rows = await db.select().from(appUsers).where(eq(appUsers.id, id)).limit(1);
  return rows[0] ? toRow(rows[0]) : null;
}

export async function createAppUser(input: {
  email: string;
  role: Role;
  displayName?: string | null;
  createdBy: string;
  password?: string;
  mustChangePassword?: boolean;
}): Promise<AppUserRow> {
  await ensureAppUsersTable();
  const rows = await db
    .insert(appUsers)
    .values({
      email: normalizeEmail(input.email),
      role: input.role,
      displayName: input.displayName?.trim() || null,
      createdBy: input.createdBy,
      passwordHash: input.password ? await hashPassword(input.password) : null,
      mustChangePassword: input.mustChangePassword ?? Boolean(input.password)
    })
    .returning();
  return toRow(rows[0]);
}

export async function updateAppUser(
  id: number,
  patch: { role?: Role; active?: boolean; displayName?: string | null }
): Promise<AppUserRow | null> {
  await ensureAppUsersTable();
  const set: Partial<typeof appUsers.$inferInsert> = { updatedAt: new Date() };
  if (patch.role) set.role = patch.role;
  if (typeof patch.active === 'boolean') set.active = patch.active;
  if (patch.displayName !== undefined) set.displayName = patch.displayName?.trim() || null;
  const rows = await db.update(appUsers).set(set).where(eq(appUsers.id, id)).returning();
  if (rows[0] && patch.active === false) await revokeSessionsForUser(id);
  return rows[0] ? toRow(rows[0]) : null;
}

export async function deleteAppUser(id: number): Promise<boolean> {
  await ensureAppUsersTable();
  const rows = await db.delete(appUsers).where(eq(appUsers.id, id)).returning({ id: appUsers.id });
  return rows.length > 0;
}

export async function touchAppUserLogin(email: string): Promise<void> {
  await ensureAppUsersTable();
  await db
    .update(appUsers)
    .set({ lastLoginAt: new Date() })
    .where(eq(appUsers.email, normalizeEmail(email)));
}

// ---------------------------------------------------------------------------
// Contraseñas y bloqueo por intentos fallidos
// ---------------------------------------------------------------------------
export const MAX_FAILED_ATTEMPTS = Number(process.env.AUTH_MAX_FAILED_ATTEMPTS || 5);
export const LOCK_MINUTES = Number(process.env.AUTH_LOCK_MINUTES || 15);

/** Datos para el login (incluye el hash: nunca devolverlo al cliente). */
export async function getLoginRecord(username: string) {
  await ensureAppUsersTable();
  const rows = await db.select().from(appUsers).where(eq(appUsers.email, normalizeUsername(username))).limit(1);
  return rows[0] || null;
}

export async function getPasswordHash(id: number): Promise<string | null> {
  await ensureAppUsersTable();
  const rows = await db.select({ h: appUsers.passwordHash }).from(appUsers).where(eq(appUsers.id, id)).limit(1);
  return rows[0]?.h || null;
}

export async function registerFailedLogin(id: number): Promise<void> {
  await db.execute(sql`UPDATE app_users SET
      failed_attempts = failed_attempts + 1,
      locked_until = CASE WHEN failed_attempts + 1 >= ${MAX_FAILED_ATTEMPTS}
        THEN now() + make_interval(mins => ${LOCK_MINUTES}) ELSE locked_until END
    WHERE id = ${id}`);
}

export async function registerSuccessfulLogin(id: number): Promise<void> {
  await db
    .update(appUsers)
    .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(appUsers.id, id));
}

/** Cambia la contraseña. mustChange=true la deja como temporal (se pide cambiarla al entrar). */
export async function setAppUserPassword(id: number, password: string, mustChange: boolean): Promise<void> {
  await ensureAppUsersTable();
  await db
    .update(appUsers)
    .set({
      passwordHash: await hashPassword(password),
      mustChangePassword: mustChange,
      failedAttempts: 0,
      lockedUntil: null,
      updatedAt: new Date()
    })
    .where(eq(appUsers.id, id));
}

// ---------------------------------------------------------------------------
// Sesiones (en Postgres: sobreviven a un reinicio del servidor)
// En la base se guarda solo el sha256 del token; el token va en una cookie HttpOnly.
// ---------------------------------------------------------------------------
export const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export async function createSession(userId: number, meta: { ip?: string; userAgent?: string } = {}) {
  await ensureAppUsersTable();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
  await db.insert(appSessions).values({
    tokenHash: sha256(token),
    userId,
    expiresAt,
    ip: meta.ip?.slice(0, 80) || null,
    userAgent: meta.userAgent?.slice(0, 300) || null
  });
  return { token, expiresAt };
}

export interface SessionUser {
  sessionId: number;
  id: number;
  username: string;
  displayName: string | null;
  role: Role;
  mustChangePassword: boolean;
}

/** Usuario de una sesión vigente y activa, o null. Lee rol y estado en vivo. */
export async function getSessionUser(token: string): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  await ensureAppUsersTable();
  const rows = await db
    .select({
      sessionId: appSessions.id,
      lastSeenAt: appSessions.lastSeenAt,
      id: appUsers.id,
      username: appUsers.email,
      displayName: appUsers.displayName,
      role: appUsers.role,
      active: appUsers.active,
      mustChangePassword: appUsers.mustChangePassword
    })
    .from(appSessions)
    .innerJoin(appUsers, eq(appUsers.id, appSessions.userId))
    .where(and(eq(appSessions.tokenHash, sha256(token)), gt(appSessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r || !r.active || !isRole(r.role)) return null;
  if (Date.now() - r.lastSeenAt.getTime() > 5 * 60_000) {
    void db.update(appSessions).set({ lastSeenAt: new Date() }).where(eq(appSessions.id, r.sessionId)).catch(() => null);
  }
  return {
    sessionId: r.sessionId,
    id: r.id,
    username: r.username,
    displayName: r.displayName,
    role: r.role,
    mustChangePassword: r.mustChangePassword
  };
}

export async function revokeSession(token: string): Promise<void> {
  if (!token) return;
  await ensureAppUsersTable();
  await db.delete(appSessions).where(eq(appSessions.tokenHash, sha256(token)));
}

/** Cierra todas las sesiones del usuario (salvo, opcionalmente, una). */
export async function revokeSessionsForUser(userId: number, exceptSessionId?: number): Promise<void> {
  await ensureAppUsersTable();
  await db
    .delete(appSessions)
    .where(exceptSessionId ? and(eq(appSessions.userId, userId), ne(appSessions.id, exceptSessionId)) : eq(appSessions.userId, userId));
}

export async function purgeExpiredSessions(): Promise<void> {
  await ensureAppUsersTable();
  await db.execute(sql`DELETE FROM app_sessions WHERE expires_at < now()`);
}

// ---------------------------------------------------------------------------
// Super root inicial
// ---------------------------------------------------------------------------
/**
 * Crea el super root si no existe. Usuario: SUPERADMIN_USERNAME (por defecto "root").
 * Contraseña inicial: SUPERADMIN_INITIAL_PASSWORD; si no está, se genera una y se muestra
 * UNA vez en el log del servidor. En ambos casos queda marcada para cambiarla al entrar.
 * Con force=true (script root:reset) vuelve a poner la contraseña inicial y lo reactiva.
 */
export async function ensureSuperRoot(opts: { force?: boolean; log?: (msg: string) => void } = {}) {
  const log = opts.log || ((m: string) => console.warn(m));
  await ensureAppUsersTable();
  const username = normalizeUsername(process.env.SUPERADMIN_USERNAME || 'root');
  const existing = await getLoginRecord(username);
  if (existing && !opts.force) {
    if (existing.role !== 'superadmin') {
      log(`[auth] El usuario "${username}" existe pero no es superadmin; no se modifica.`);
    }
    return { username, created: false, generatedPassword: null as string | null };
  }
  const envPassword = process.env.SUPERADMIN_INITIAL_PASSWORD || '';
  const password = envPassword.length >= 10 ? envPassword : generateTemporaryPassword();
  const generated = password !== envPassword;
  if (existing) {
    await db.update(appUsers).set({ role: 'superadmin', active: true, updatedAt: new Date() }).where(eq(appUsers.id, existing.id));
    await setAppUserPassword(existing.id, password, true);
    await revokeSessionsForUser(existing.id);
  } else {
    await createAppUser({
      email: username,
      role: 'superadmin',
      displayName: 'Super root',
      createdBy: 'sistema',
      password,
      mustChangePassword: true
    });
  }
  if (generated) {
    log(
      `[auth] Super root "${username}" ${existing ? 'restablecido' : 'creado'} con contraseña temporal: ${password}  ` +
        '(se pide cambiarla al entrar; para elegirla vos definí SUPERADMIN_INITIAL_PASSWORD, mínimo 10 caracteres)'
    );
  } else {
    log(`[auth] Super root "${username}" ${existing ? 'restablecido' : 'creado'} con SUPERADMIN_INITIAL_PASSWORD (se pide cambiarla al entrar).`);
  }
  return { username, created: !existing, generatedPassword: generated ? password : null };
}
