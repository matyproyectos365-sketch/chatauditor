// ============================================================================
// Permiso necesario para cada ruta /api. El servidor lo controla siempre,
// aunque la interfaz oculte el botón. La primera regla que coincide gana;
// lo que no figura acá exige "ver" (todos los roles con acceso).
// Las rutas se escriben sin el prefijo /api.
// ============================================================================
import type { NextFunction, Response } from 'express';
import type { Permission } from '../auth/roles.ts';
import { hasPermission } from '../auth/roles.ts';
import type { AuthRequest } from './auth.ts';

export interface RoutePermissionRule {
  method: string; // "*" = cualquiera
  pattern: RegExp;
  perm: Permission;
}

export const ROUTE_PERMISSIONS: RoutePermissionRule[] = [
  { method: '*', pattern: /^\/admin(\/|$)/, perm: 'usuarios' },
  { method: '*', pattern: /^\/audit(\/|$)/, perm: 'auditar' },
  { method: '*', pattern: /^\/extract-chat(\/|$)/, perm: 'auditar' },
  { method: 'POST', pattern: /^\/integrations\/fetch-context$/, perm: 'auditar' },
  { method: 'POST', pattern: /^\/db\/audits$/, perm: 'auditar' },
  { method: 'POST', pattern: /^\/db\/spend$/, perm: 'auditar' },
  { method: 'PUT', pattern: /^\/db\/churn-overrides$/, perm: 'auditar' },
  // Ajustes del espacio: el servidor además ignora glosario/promos/rigidez sin "entrenar".
  { method: 'PUT', pattern: /^\/db\/settings$/, perm: 'auditar' },
  // Conocimiento y casos de entrenamiento (contienen chats): leer y escribir exige "entrenar".
  { method: '*', pattern: /^\/knowledge-backup$/, perm: 'entrenar' },
  { method: '*', pattern: /^\/training-examples$/, perm: 'entrenar' },
  { method: '*', pattern: /^\/db\/training-examples$/, perm: 'entrenar' },
  { method: '*', pattern: /^\/db\/knowledge-backup$/, perm: 'entrenar' },
  // Aprendizaje supervisado: auditores consultan y envían correcciones; decidir, editar,
  // revertir, sugerir y correr el banco de pruebas es de quien puede entrenar.
  { method: 'GET', pattern: /^\/learning(\/|$)/, perm: 'auditar' },
  { method: 'POST', pattern: /^\/learning\/cases$/, perm: 'auditar' },
  { method: '*', pattern: /^\/learning(\/|$)/, perm: 'entrenar' },
  { method: 'POST', pattern: /^\/autonomous\//, perm: 'motor' },
  { method: 'POST', pattern: /^\/db\/autonomous-run$/, perm: 'motor' }
];

export function requiredPermission(method: string, path: string): Permission {
  const rule = ROUTE_PERMISSIONS.find(
    (r) => (r.method === '*' || r.method === method.toUpperCase()) && r.pattern.test(path)
  );
  return rule?.perm || 'ver';
}

/** Middleware: usar después de requireUser, montado en "/api". */
export const enforceRoutePermissions = (req: AuthRequest, res: Response, next: NextFunction) => {
  const perm = requiredPermission(req.method, req.path);
  if (!hasPermission(req.role, perm)) {
    return res.status(403).json({ error: 'Tu usuario no tiene permiso para esta acción.' });
  }
  return next();
};
