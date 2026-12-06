import { Request, Response, NextFunction } from 'express';
import { getOrCreateUser } from '../db/users.ts';
import { getSessionUser } from '../db/appUsers.ts';
import { Permission, Role, hasPermission } from '../auth/roles.ts';

// ---------------------------------------------------------------------------
// Login propio de AuditIA (usuario + contraseña, sin Google/Firebase).
//   - La sesión es un token aleatorio en una cookie HttpOnly; en Postgres
//     (tabla app_sessions) se guarda solo su sha256.
//   - Rol y estado (activo/inactivo) se leen de app_users en cada pedido, así que
//     desactivar a alguien o cambiarle el rol rige en el acto.
//   - El super root se crea al arrancar (ver ensureSuperRoot en src/db/appUsers.ts).
// Si no hay sesión válida, no entra (falla cerrado).
// ---------------------------------------------------------------------------

export interface SessionPrincipal {
  /** Identificador estable: "local:<id de app_users>". */
  uid: string;
  /** Nombre de usuario (se llama email por compatibilidad con el resto del código). */
  email: string;
  name: string | null;
  id: number;
  sessionId: number;
  mustChangePassword: boolean;
}

export interface AuthRequest extends Request {
  user?: SessionPrincipal;
  role?: Role;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
  };
}

export const SESSION_COOKIE = 'auditia_session';
/** Encabezado obligatorio en pedidos que modifican algo (protección CSRF). */
export const CSRF_HEADER = 'x-auditia';

export const cookieSecure = (): boolean => {
  const flag = String(process.env.COOKIE_SECURE || '').toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return process.env.NODE_ENV === 'production';
};

export function readCookie(req: Request, name: string): string {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

/**
 * Los pedidos que no son GET/HEAD/OPTIONS tienen que traer el encabezado x-auditia.
 * Un sitio ajeno no puede agregarlo sin permiso CORS (y el servidor no habilita CORS),
 * así que no puede usar la cookie de sesión de otra persona.
 */
export const requireCsrfHeader = (req: Request, res: Response, next: NextFunction) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.header(CSRF_HEADER) !== '1') {
    return res.status(403).json({ error: 'Pedido rechazado (falta el encabezado de seguridad).' });
  }
  return next();
};

// Mientras la contraseña sea temporal, solo se puede ver la sesión, cambiarla o salir.
const ALLOWED_WHILE_TEMP_PASSWORD = new Set(['/me', '/auth/change-password', '/auth/logout']);

/** Exige una sesión válida de un usuario activo. Sirve para todas las rutas /api. */
export const requireUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.user && req.role) return next();

  const token = readCookie(req, SESSION_COOKIE);
  if (!token) {
    return res.status(401).json({ error: 'No autorizado: iniciá sesión para continuar.' });
  }

  let session;
  try {
    session = await getSessionUser(token);
  } catch (err: any) {
    console.error('No se pudo validar la sesión (Postgres):', err?.message || err);
    return res.status(503).json({ error: 'No se pudo validar la sesión. Revisá la conexión a la base de datos.' });
  }
  if (!session) {
    return res.status(401).json({ error: 'No autorizado: sesión inválida o expirada.' });
  }

  req.user = {
    uid: `local:${session.id}`,
    email: session.username,
    name: session.displayName,
    id: session.id,
    sessionId: session.sessionId,
    mustChangePassword: session.mustChangePassword
  };
  req.role = session.role;

  const path = (req.baseUrl === '/api' ? req.path : req.originalUrl.replace(/^\/api/, '').split('?')[0]) || '/';
  if (session.mustChangePassword && !ALLOWED_WHILE_TEMP_PASSWORD.has(path)) {
    return res.status(403).json({ error: 'Tenés que cambiar la contraseña temporal antes de continuar.', mustChangePassword: true });
  }
  return next();
};

/** Exige un permiso concreto (usar después de requireUser). */
export const requirePermission =
  (perm: Permission) => (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!hasPermission(req.role, perm)) {
      return res.status(403).json({ error: 'Tu usuario no tiene permiso para esta acción.' });
    }
    return next();
  };

/**
 * requireUser + sincroniza el usuario con la tabla users de Postgres (rutas /api/db/*).
 */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  await requireUser(req, res, async () => {
    try {
      const u = req.user!;
      req.dbUser = await getOrCreateUser(u.uid, u.email, u.name);
      return next();
    } catch (error) {
      console.error('Error sincronizando usuario con la base de datos:', error);
      return res.status(503).json({ error: 'No se pudo sincronizar el usuario con la base de datos.' });
    }
  });
};
