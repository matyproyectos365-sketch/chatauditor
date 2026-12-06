// ============================================================================
// Roles y permisos de AuditIA (compartido entre servidor y navegador).
// ============================================================================

export type Permission =
  | 'ver' // ver ranking, errores críticos, tendencias y auditorías guardadas
  | 'auditar' // auditar chats, extraer texto de PDF/capturas, consultar CRM/Botmaker
  | 'entrenar' // glosario, promociones, ejemplos de autoalimentación y backup de conocimiento
  | 'motor' // configurar y ejecutar el motor autónomo, presupuesto diario
  | 'usuarios'; // crear, editar y desactivar usuarios

export type Role = 'superadmin' | 'admin' | 'supervisor' | 'auditor' | 'lector';

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  superadmin: ['ver', 'auditar', 'entrenar', 'motor', 'usuarios'],
  admin: ['ver', 'auditar', 'entrenar', 'motor', 'usuarios'],
  supervisor: ['ver', 'auditar', 'entrenar', 'motor'],
  auditor: ['ver', 'auditar'],
  lector: ['ver']
};

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: 'Superusuario',
  admin: 'Administrador',
  supervisor: 'Supervisor',
  auditor: 'Auditor',
  lector: 'Solo lectura'
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  superadmin: 'Todo, incluido crear administradores. Es el super root creado al iniciar el servidor (SUPERADMIN_USERNAME); no se asigna desde la pantalla.',
  admin: 'Todo, y gestiona supervisores, auditores y lectores.',
  supervisor: 'Audita, entrena la IA (glosario, promos, ejemplos) y maneja el motor autónomo.',
  auditor: 'Audita chats y ve los reportes.',
  lector: 'Solo ve ranking, errores críticos, tendencias y auditorías.'
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  ver: 'Ver reportes',
  auditar: 'Auditar chats',
  entrenar: 'Entrenar IA',
  motor: 'Motor autónomo',
  usuarios: 'Gestionar usuarios'
};

/** Roles que se pueden asignar desde la pantalla de usuarios (superadmin solo el super root del servidor). */
export const ASSIGNABLE_ROLES: Role[] = ['admin', 'supervisor', 'auditor', 'lector'];

export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && value in ROLE_PERMISSIONS;

export const permissionsFor = (role: Role | null | undefined): Permission[] =>
  role && isRole(role) ? ROLE_PERMISSIONS[role] : [];

export const hasPermission = (role: Role | null | undefined, perm: Permission): boolean =>
  permissionsFor(role).includes(perm);

/** Qué roles puede crear/editar quien tiene el rol `actor`. */
export const canManageRole = (actor: Role, target: Role): boolean => {
  if (target === 'superadmin') return false;
  if (actor === 'superadmin') return true;
  if (actor === 'admin') return target !== 'admin';
  return false;
};
