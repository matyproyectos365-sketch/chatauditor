// ============================================================================
// Base de promociones guardada vs. base oficial vigente.
//
// La configuración del espacio de trabajo guarda una copia del texto de
// promociones (settings.promosText). Antes, esa copia quedaba congelada: cuando
// se actualizaba la base oficial en el código, las auditorías seguían usando la
// copia vieja guardada en la base de datos.
//
// Regla: si el texto guardado es idéntico a una versión oficial ANTERIOR (sin
// cambios del usuario), se usa la versión oficial vigente. Si el usuario la
// editó, se respeta su versión. Solo para el servidor (usa node:crypto).
// ============================================================================
import { createHash } from 'node:crypto';
import { OFFICIAL_GLOSSARY_BOT, OFFICIAL_RETENTION_PROMOS } from '../constants/officialKnowledgeBase.ts';

/** sha256 del texto normalizado de cada versión oficial anterior. */
export const PREVIOUS_OFFICIAL_PROMOS_SHA256: ReadonlySet<string> = new Set<string>([
  // Base hasta el 2026-12-09 (Combo 2 y 3 todavía con Clarin.com 50% x 6 y Solo Tarjeta 50% x 4 como optativas).
  'b76ae3099727c84bc317f572ad791778156496922b3364eb6ea618ba14bbade6'
]);

const normalize = (text: string) => String(text || '').replace(/\r\n/g, '\n').trim();

export function promosTextHash(text: string): string {
  return createHash('sha256').update(normalize(text)).digest('hex');
}

export type PromosSource = 'oficial' | 'oficial-actualizada' | 'personalizada';

export function resolveActivePromosText(
  stored?: string | null,
  previousHashes: ReadonlySet<string> = PREVIOUS_OFFICIAL_PROMOS_SHA256
): { text: string; source: PromosSource } {
  const value = normalize(String(stored ?? ''));
  if (!value || value === normalize(OFFICIAL_RETENTION_PROMOS)) {
    return { text: OFFICIAL_RETENTION_PROMOS, source: 'oficial' };
  }
  if (previousHashes.has(promosTextHash(value))) {
    return { text: OFFICIAL_RETENTION_PROMOS, source: 'oficial-actualizada' };
  }
  return { text: String(stored), source: 'personalizada' };
}

/** sha256 del texto normalizado de cada versión oficial ANTERIOR del Glosario. */
export const PREVIOUS_OFFICIAL_GLOSSARY_SHA256: ReadonlySet<string> = new Set<string>([
  // Glosario hasta el 2026-12-16 (cierre por inactividad a los 60 minutos, sin la excepción de PEC).
  '64db9fb7ace5e458fe9a7ef4bf8211279a9c92a1006a58b59f3051a2361b4b59'
]);

/** Igual que resolveActivePromosText, para el Glosario guardado en la configuración. */
export function resolveActiveGlossaryText(
  stored?: string | null,
  previousHashes: ReadonlySet<string> = PREVIOUS_OFFICIAL_GLOSSARY_SHA256
): { text: string; source: PromosSource } {
  const value = normalize(String(stored ?? ''));
  if (!value || value === normalize(OFFICIAL_GLOSSARY_BOT)) {
    return { text: OFFICIAL_GLOSSARY_BOT, source: 'oficial' };
  }
  if (previousHashes.has(promosTextHash(value))) {
    return { text: OFFICIAL_GLOSSARY_BOT, source: 'oficial-actualizada' };
  }
  return { text: String(stored), source: 'personalizada' };
}
