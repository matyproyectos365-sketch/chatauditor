import React, { useState } from 'react';
import { AlertCircle, KeyRound, Loader2, LogIn, LogOut, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ThemeToggle } from './ThemeToggle';

const inputCls =
  'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-blue/30 focus:border-brand-blue';

const ErrorBox: React.FC<{ text: string }> = ({ text }) => (
  <div
    role="alert"
    className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs font-medium text-rose-900 flex items-center gap-2 text-left"
  >
    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
    <span>{text}</span>
  </div>
);

/** Pantalla de ingreso con usuario y contraseña. */
export const LoginScreen: React.FC = () => {
  const { login, loading, authError } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setSending(true);
    const ok = await login(username, password);
    setSending(false);
    if (!ok) setPassword('');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center px-4">
      <form
        onSubmit={submit}
        className="relative w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4"
      >
        <ThemeToggle className="absolute top-3 right-3" />
        <div className="text-center space-y-1">
          <img src="/logo-365.png" alt="365" width={72} height={72} className="mx-auto mb-2 w-[72px] h-[72px] object-contain" />
          <h1 className="text-lg font-bold">AuditIA</h1>
          <p className="text-sm text-slate-600">Ingresá con tu usuario y contraseña.</p>
        </div>
        {authError && <ErrorBox text={authError} />}
        <label className="block text-xs font-semibold text-slate-700 space-y-1">
          <span>Usuario</span>
          <input
            className={inputCls}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700 space-y-1">
          <span>Contraseña</span>
          <input
            className={inputCls}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <button
          type="submit"
          disabled={loading || sending}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-brand-blue hover:bg-blue-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
        >
          {loading || sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          {loading ? 'Verificando sesión…' : 'Ingresar'}
        </button>
        <p className="text-[11px] text-slate-500 text-center">
          ¿Olvidaste la contraseña? Pedile a un administrador que te la restablezca.
        </p>
      </form>
    </div>
  );
};

/** Formulario de cambio de contraseña (obligatorio con contraseña temporal, o a pedido). */
export const ChangePasswordForm: React.FC<{ forced?: boolean; onDone?: () => void; onCancel?: () => void }> = ({
  forced,
  onDone,
  onCancel
}) => {
  const { changePassword, signOut, user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== repeat) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setSending(true);
    const problem = await changePassword(current, next);
    setSending(false);
    if (problem) {
      setError(problem);
      return;
    }
    setOk(true);
    setCurrent('');
    setNext('');
    setRepeat('');
    onDone?.();
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-brand-blue" />
          {forced ? 'Elegí tu contraseña' : 'Cambiar contraseña'}
        </h2>
        <p className="text-xs text-slate-600">
          {forced
            ? `Hola ${user?.displayName || user?.username || ''}. Entraste con una contraseña temporal: elegí una propia para continuar.`
            : 'Al cambiarla se cierran tus otras sesiones abiertas.'}{' '}
          Mínimo 10 caracteres, sin incluir tu usuario.
        </p>
      </div>
      {error && <ErrorBox text={error} />}
      {ok && !forced && <p className="text-xs text-emerald-700">Contraseña cambiada.</p>}
      <input
        className={inputCls}
        type="password"
        placeholder={forced ? 'Contraseña temporal' : 'Contraseña actual'}
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        autoComplete="current-password"
        required
      />
      <input
        className={inputCls}
        type="password"
        placeholder="Contraseña nueva"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        autoComplete="new-password"
        minLength={10}
        required
      />
      <input
        className={inputCls}
        type="password"
        placeholder="Repetí la contraseña nueva"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
        autoComplete="new-password"
        minLength={10}
        required
      />
      <div className="flex flex-wrap justify-end gap-2">
        {forced ? (
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir
          </button>
        ) : (
          onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cerrar
            </button>
          )
        )}
        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-brand-blue hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Guardar contraseña
        </button>
      </div>
    </form>
  );
};

/** Pantalla completa cuando la contraseña es temporal. */
export const ForcedPasswordChangeScreen: React.FC = () => (
  <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center px-4">
    <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
      <ChangePasswordForm forced />
    </div>
  </div>
);

/** Ventana para cambiar la contraseña desde la barra superior. */
export const ChangePasswordDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center overflow-y-auto p-4">
    <div className="bg-white rounded-xl border border-slate-200 w-full max-w-sm my-16 p-5 relative">
      <button
        type="button"
        onClick={onClose}
        className="absolute top-3 right-3 p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
        aria-label="Cerrar"
      >
        <X className="w-4 h-4" />
      </button>
      <ChangePasswordForm onCancel={onClose} />
    </div>
  </div>
);
