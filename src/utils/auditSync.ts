// ============================================================================
// Envío de auditorías a la base (Postgres) con reintentos.
//
// Antes se mandaba una sola vez y cualquier error se ignoraba (.catch(() => null)),
// sin mirar si el servidor respondió bien. En Render gratis el servidor se duerme y
// tarda en despertar: ese primer envío podía fallar y la auditoría quedaba solo en el
// navegador. Ahora se reintenta, y lo que no se pudo guardar queda en una cola que se
// vuelve a probar sola y se puede ver en pantalla.
// ============================================================================
import type { StoredAuditSummary } from './auditStorage';

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

const pending = new Map<string, StoredAuditSummary>();
const listeners = new Set<(count: number) => void>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let lastFetcher: Fetcher | null = null;

/** Esperas entre intentos dentro de un mismo envío (ms). */
export const RETRY_DELAYS_MS = [2000, 8000, 20000];
/** Cada cuánto se vuelve a probar la cola si quedó algo sin guardar (ms). */
export const QUEUE_RETRY_MS = 60_000;

const notify = () => listeners.forEach((fn) => fn(pending.size));

export function pendingAuditCount(): number {
  return pending.size;
}

export function onPendingAuditsChange(fn: (count: number) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postOnce(fetcher: Fetcher, entries: StoredAuditSummary[]): Promise<boolean> {
  try {
    const res = await fetcher('/api/db/audits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entries.length === 1 ? { audit: entries[0] } : { audits: entries })
    });
    return res.ok;
  } catch {
    return false;
  }
}

function scheduleQueueRetry() {
  if (retryTimer || pending.size === 0 || !lastFetcher) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (lastFetcher && pending.size > 0) void syncAuditsToDb(lastFetcher, [...pending.values()], { delays: [] });
  }, QUEUE_RETRY_MS);
}

/**
 * Manda auditorías a la base. Devuelve true si quedaron guardadas.
 * Lo que falla después de los reintentos queda en la cola (pendingAuditCount).
 */
export async function syncAuditsToDb(
  fetcher: Fetcher,
  entries: StoredAuditSummary[],
  opts: { delays?: number[] } = {}
): Promise<boolean> {
  const list = entries.filter((e) => e && typeof e.id === 'string' && e.operadorAuditado);
  if (list.length === 0) return true;
  lastFetcher = fetcher;
  for (const e of list) pending.set(e.id, e);
  notify();
  const delays = opts.delays ?? RETRY_DELAYS_MS;
  // El servidor guarda hasta 250 por envío.
  const chunks: StoredAuditSummary[][] = [];
  for (let i = 0; i < list.length; i += 200) chunks.push(list.slice(i, i + 200));
  let allOk = true;
  for (const chunk of chunks) {
    let ok = await postOnce(fetcher, chunk);
    for (let i = 0; !ok && i < delays.length; i++) {
      await wait(delays[i]);
      ok = await postOnce(fetcher, chunk);
    }
    if (ok) {
      // Solo se saca de la cola si no cambió mientras tanto (misma versión).
      for (const e of chunk) if (pending.get(e.id) === e) pending.delete(e.id);
    } else {
      allOk = false;
    }
  }
  notify();
  scheduleQueueRetry();
  return allOk;
}

/** Solo para pruebas. */
export function __resetAuditSyncForTests(): void {
  pending.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  lastFetcher = null;
  notify();
}
