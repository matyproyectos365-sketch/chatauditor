import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Permission, Role } from '../auth/roles';
import { apiFetch } from '../lib/apiFetch';

/** Usuario conectado (login propio de AuditIA: usuario + contraseña). */
export interface SessionUser {
  uid: string;
  /** Nombre de usuario (se llama email por compatibilidad con el resto de la app). */
  email: string;
  username: string;
  displayName: string | null;
  mustChangePassword: boolean;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  authError: string | null;
  login: (username: string, password: string) => Promise<boolean>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  role: Role | null;
  permissions: Permission[];
  can: (perm: Permission) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);

  const clear = () => {
    setUser(null);
    setRole(null);
    setPermissions([]);
  };

  /** Pregunta al servidor quién es el usuario de la cookie de sesión. */
  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch('/api/me');
      if (!res.ok) {
        clear();
        if (res.status >= 500) setAuthError('No se pudo validar la sesión con el servidor.');
        return;
      }
      const me = await res.json();
      setUser({
        uid: String(me.uid || ''),
        email: String(me.username || me.email || ''),
        username: String(me.username || me.email || ''),
        displayName: me.name || null,
        mustChangePassword: Boolean(me.mustChangePassword)
      });
      setRole(me.role || null);
      setPermissions(Array.isArray(me.permissions) ? me.permissions : []);
    } catch {
      clear();
      setAuthError('No se pudo conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      setAuthError(null);
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: username.trim(), password })
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setAuthError(data?.error || 'No se pudo iniciar sesión.');
          return false;
        }
        await refresh();
        return true;
      } catch {
        setAuthError('No se pudo conectar con el servidor.');
        return false;
      }
    },
    [refresh]
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<string | null> => {
      try {
        const res = await apiFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return data?.error || 'No se pudo cambiar la contraseña.';
        await refresh();
        return null;
      } catch {
        return 'No se pudo conectar con el servidor.';
      }
    },
    [refresh]
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Aunque falle la red, se limpia la sesión local.
    }
    clear();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        login,
        changePassword,
        signOut,
        refresh,
        authFetch: apiFetch,
        role,
        permissions,
        can: (perm: Permission) => permissions.includes(perm)
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
