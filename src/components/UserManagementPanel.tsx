import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Copy, KeyRound, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import { apiFetch } from '../lib/apiFetch';
import { useAuth } from '../contexts/AuthContext';
import {
  ASSIGNABLE_ROLES,
  PERMISSION_LABELS,
  Permission,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  Role,
  canManageRole
} from '../auth/roles';

interface AppUserRow {
  id: number;
  email: string;
  displayName: string | null;
  role: Role;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  lockedUntil?: string | null;
}

interface SuperadminRow {
  email: string;
  role: 'superadmin';
  fromEnv: true;
}

const ALL_PERMISSIONS: Permission[] = ['ver', 'auditar', 'entrenar', 'motor', 'usuarios'];

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
    : 'Nunca';

const readError = async (res: Response, fallback: string) => {
  const data = await res.json().catch(() => null);
  return (data && typeof data.error === 'string' && data.error) || fallback;
};

export const UserManagementPanel: React.FC = () => {
  const { role: viewerRole, user } = useAuth();
  const [users, setUsers] = useState<AppUserRow[]>([]);
  const [superadmins, setSuperadmins] = useState<SuperadminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  // Contraseña temporal recién generada: se muestra una sola vez para entregarla.
  const [issued, setIssued] = useState<{ username: string; password: string } | null>(null);
  const [newRole, setNewRole] = useState<Role>('auditor');
  const [creating, setCreating] = useState(false);

  const myEmail = (user?.email || '').toLowerCase();
  const assignable = useMemo(
    () => (viewerRole ? ASSIGNABLE_ROLES.filter((r) => canManageRole(viewerRole, r)) : []),
    [viewerRole]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/users');
      if (!res.ok) throw new Error(await readError(res, 'No se pudo cargar la lista de usuarios.'));
      const data = await res.json();
      setUsers(Array.isArray(data.users) ? data.users : []);
      setSuperadmins(Array.isArray(data.superadmins) ? data.superadmins : []);
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar la lista de usuarios.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newEmail, displayName: newName, role: newRole, password: newPassword })
      });
      if (!res.ok) throw new Error(await readError(res, 'No se pudo crear el usuario.'));
      const data = await res.json().catch(() => ({}));
      const username = newEmail.trim().toLowerCase();
      setIssued({ username, password: data?.temporaryPassword || newPassword });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      flash('Usuario creado. Al entrar por primera vez va a tener que elegir su propia contraseña.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'No se pudo crear el usuario.');
    } finally {
      setCreating(false);
    }
  };

  const patchUser = async (row: AppUserRow, patch: Partial<Pick<AppUserRow, 'role' | 'active'>>) => {
    setError(null);
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/api/admin/users/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      if (!res.ok) throw new Error(await readError(res, 'No se pudo actualizar el usuario.'));
      flash('Cambios guardados.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'No se pudo actualizar el usuario.');
    } finally {
      setBusyId(null);
    }
  };

  const resetPassword = async (row: AppUserRow) => {
    if (!window.confirm(`¿Restablecer la contraseña de ${row.email}? Se cierran sus sesiones y va a tener que elegir una nueva al entrar.`)) return;
    setError(null);
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/api/admin/users/${row.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (!res.ok) throw new Error(await readError(res, 'No se pudo restablecer la contraseña.'));
      const data = await res.json().catch(() => ({}));
      if (data?.temporaryPassword) setIssued({ username: row.email, password: data.temporaryPassword });
      flash('Contraseña restablecida.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'No se pudo restablecer la contraseña.');
    } finally {
      setBusyId(null);
    }
  };

  const removeUser = async (row: AppUserRow) => {
    if (!window.confirm(`¿Borrar a ${row.email}? Va a perder el acceso a AuditIA.`)) return;
    setError(null);
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/api/admin/users/${row.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await readError(res, 'No se pudo borrar el usuario.'));
      flash('Usuario borrado.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'No se pudo borrar el usuario.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Users className="w-5 h-5 text-brand-blue" />
        <h2 className="text-lg font-bold text-slate-900">Usuarios y permisos</h2>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs font-medium text-rose-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {issued && (
        <div role="status" className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-950 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">
              Contraseña temporal de <span className="font-mono">{issued.username}</span>. Copiala y entregásela por un canal
              privado: no se vuelve a mostrar.
            </p>
            <button type="button" onClick={() => setIssued(null)} aria-label="Cerrar" className="p-1 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="px-2 py-1 rounded bg-white border border-amber-200 font-mono text-sm break-all">{issued.password}</code>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(issued.password).then(() => flash('Copiada.')).catch(() => null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 bg-white font-semibold cursor-pointer"
            >
              <Copy className="w-3 h-3" /> Copiar
            </button>
          </div>
          <p>Al entrar con ella, AuditIA le pide elegir una contraseña propia.</p>
        </div>
      )}

      {/* Alta de usuario */}
      <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-brand-blue" />
          <h3 className="text-sm font-semibold text-slate-900">Crear usuario</h3>
        </div>
        <p className="text-xs text-slate-500">
          Elegí un nombre de usuario y el rol. Si dejás la contraseña vacía, AuditIA genera una temporal y te la muestra
          una vez. En el primer ingreso la persona tiene que cambiarla.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.4fr_1fr_1.4fr_auto] items-end">
          <label className="text-xs font-medium text-slate-700 space-y-1">
            <span>Usuario</span>
            <input
              type="text"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value.toLowerCase())}
              placeholder="jperez"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              pattern="[a-z0-9][a-z0-9._@\-]{2,63}"
              title="De 3 a 64 caracteres: minúsculas, números, punto, guion, guion bajo o @"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700 space-y-1">
            <span>Nombre (opcional)</span>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700 space-y-1">
            <span>Rol</span>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as Role)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
            >
              {assignable.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-700 space-y-1">
            <span>Contraseña temporal (opcional)</span>
            <input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Vacía = se genera una"
              autoComplete="new-password"
              minLength={10}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={creating || !newEmail.trim()}
            className="px-4 py-2 text-sm font-semibold text-white bg-brand-blue hover:bg-blue-700 rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {creating ? 'Creando…' : 'Crear'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">{ROLE_DESCRIPTIONS[newRole]}</p>
      </form>

      {/* Lista */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto relative">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="px-4 py-2 font-semibold">Usuario</th>
                <th className="px-4 py-2 font-semibold">Rol</th>
                <th className="px-4 py-2 font-semibold">Estado</th>
                <th className="px-4 py-2 font-semibold">Último ingreso</th>
                <th className="px-4 py-2 font-semibold sr-only">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {superadmins.map((s) => (
                <tr key={`sa-${s.email}`}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{s.email}</td>
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold">
                      <ShieldCheck className="w-3 h-3" /> Superusuario
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-500" colSpan={3}>
                    Definido en el servidor
                  </td>
                </tr>
              ))}
              {loading && (
                <tr>
                  <td className="px-4 py-4 text-slate-500" colSpan={5}>
                    Cargando usuarios…
                  </td>
                </tr>
              )}
              {!loading && users.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-slate-500" colSpan={5}>
                    Todavía no cargaste usuarios.
                  </td>
                </tr>
              )}
              {users.map((u) => {
                const isMe = u.email.toLowerCase() === myEmail;
                const editable = !isMe && viewerRole ? canManageRole(viewerRole, u.role) : false;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id} className={u.active ? '' : 'opacity-60'}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{u.displayName || u.email}</div>
                      {u.displayName && <div className="text-slate-500">{u.email}</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      {editable ? (
                        <select
                          value={u.role}
                          disabled={busy}
                          onChange={(e) => void patchUser(u, { role: e.target.value as Role })}
                          className="px-2 py-1 rounded border border-slate-200 bg-white"
                          aria-label={`Rol de ${u.email}`}
                        >
                          {assignable.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-700">
                          {ROLE_LABELS[u.role]}
                          {isMe ? ' (vos)' : ''}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {editable ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void patchUser(u, { active: !u.active })}
                          className={`px-2 py-1 rounded border font-semibold cursor-pointer ${
                            u.active
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                          title={u.active ? 'Desactivar' : 'Activar'}
                        >
                          {u.active ? 'Activo' : 'Desactivado'}
                        </button>
                      ) : (
                        <span>{u.active ? 'Activo' : 'Desactivado'}</span>
                      )}
                      {u.lockedUntil && (
                        <div className="mt-1 text-rose-700">Bloqueado hasta {formatDate(u.lockedUntil)}</div>
                      )}
                      {u.hasPassword === false && <div className="mt-1 text-amber-700">Sin contraseña</div>}
                      {u.hasPassword !== false && u.mustChangePassword && (
                        <div className="mt-1 text-slate-500">Contraseña temporal</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums">{formatDate(u.lastLoginAt)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {editable && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void resetPassword(u)}
                          className="p-1.5 text-slate-400 hover:text-brand-blue hover:bg-blue-50 rounded cursor-pointer"
                          title="Restablecer contraseña"
                          aria-label={`Restablecer contraseña de ${u.email}`}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {editable && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void removeUser(u)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          title="Borrar usuario"
                          aria-label={`Borrar ${u.email}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Matriz de permisos */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Qué puede hacer cada rol</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500 text-left">
              <tr>
                <th className="py-1.5 pr-4 font-semibold">Rol</th>
                {ALL_PERMISSIONS.map((p) => (
                  <th key={p} className="py-1.5 px-2 font-semibold text-center">
                    {PERMISSION_LABELS[p]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(Object.keys(ROLE_PERMISSIONS) as Role[]).map((r) => (
                <tr key={r}>
                  <td className="py-1.5 pr-4 font-medium text-slate-800">{ROLE_LABELS[r]}</td>
                  {ALL_PERMISSIONS.map((p) => (
                    <td key={p} className="py-1.5 px-2 text-center">
                      {ROLE_PERMISSIONS[r].includes(p) ? (
                        <span className="text-emerald-600 font-bold" aria-label="Sí">✓</span>
                      ) : (
                        <span className="text-slate-300" aria-label="No">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500">
          Los administradores no pueden crear ni modificar a otros administradores; eso lo hace solo el superusuario.
        </p>
      </div>
    </div>
  );
};
