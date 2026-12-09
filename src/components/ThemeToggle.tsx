import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

// Modo oscuro: clase "dark" en <html> (los colores están en src/index.css).
// Se recuerda en este navegador; la primera vez sigue la preferencia del sistema.
// index.html aplica la clase antes de que cargue la app para que no parpadee.
const KEY = 'auditia_theme';

export const isDarkTheme = () => document.documentElement.classList.contains('dark');

export function setDarkTheme(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  try {
    localStorage.setItem(KEY, dark ? 'dark' : 'light');
  } catch {
    /* sin almacenamiento: vale solo para esta visita */
  }
}

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [dark, setDark] = useState(() => (typeof document !== 'undefined' ? isDarkTheme() : false));

  useEffect(() => {
    setDarkTheme(dark);
  }, [dark]);

  const label = dark ? 'Pasar a modo claro' : 'Pasar a modo oscuro';
  return (
    <button
      type="button"
      onClick={() => setDark((d) => !d)}
      title={label}
      aria-label={label}
      aria-pressed={dark}
      className={`p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0 ${className}`}
    >
      {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
    </button>
  );
};
