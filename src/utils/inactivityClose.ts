// ============================================================================
// Cierre por inactividad del cliente (Glosario, 2026-12-16).
//
// Si el cliente deja de responder y, pasados 30 minutos, el operador cierra la
// conversación sin finalizar la gestión, es el procedimiento correcto: el cliente
// tiene que volver a comunicarse para terminar la baja. No es error crítico (PEC).
//
// Acá se mide, sin IA, cuánto pasó entre el último mensaje del cliente y el último
// mensaje del operador. El dato va al prompt y, si la IA igual marca un PEC, se
// pide revisión humana.
// ============================================================================
import { parseChatTranscript } from './chatParser.ts';

export const INACTIVITY_CLOSE_MINUTES = 30;

const CLOSE_RE =
  /(falta de respuesta|sin respuesta|no (hemos|he) (recibido|tenido) respuesta|inactividad|no (obtuvimos|recibimos) respuesta|cerra(mos|r[eé]) (la|esta) (conversaci[oó]n|sesi[oó]n|gesti[oó]n)|finaliza(mos|r[eé]) (la|esta) (conversaci[oó]n|sesi[oó]n)|vuelva a comunicarse|volv[eé] a comunicarte)/i;

export interface InactivityCloseInfo {
  lastClientTime: string;
  closeTime: string;
  minutesWithoutReply: number;
  /** El último mensaje del operador habla de falta de respuesta / cierre. */
  closeMessageMentionsInactivity: boolean;
  /** Pasaron 30 minutos o más y el operador cerró: cierre válido por inactividad. */
  valid: boolean;
}

function toMinutes(ts: string): number | null {
  const m = String(ts || '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min + (m[3] ? Number(m[3]) / 60 : 0);
}

/**
 * Busca un cierre del operador después del último mensaje del cliente.
 * Devuelve null si no hay marcas horarias o si el cliente habló último.
 */
export function detectInactivityClose(transcript: string, operatorName?: string): InactivityCloseInfo | null {
  const messages = parseChatTranscript(transcript, operatorName);
  let lastClient = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].speaker === 'Cliente') {
      lastClient = i;
      break;
    }
  }
  if (lastClient < 0) return null;
  const after = messages.slice(lastClient + 1).filter((m) => m.speaker === 'Operador' || m.speaker === 'Sistema');
  if (after.length === 0) return null;
  const close = after[after.length - 1];
  const start = toMinutes(messages[lastClient].timestamp);
  const end = toMinutes(close.timestamp);
  if (start === null || end === null) return null;
  let diff = end - start;
  if (diff < 0) diff += 24 * 60; // pasó la medianoche
  const minutesWithoutReply = Math.round(diff);
  const closeMessageMentionsInactivity = after.some((m) => CLOSE_RE.test(m.text));
  return {
    lastClientTime: messages[lastClient].timestamp,
    closeTime: close.timestamp,
    minutesWithoutReply,
    closeMessageMentionsInactivity,
    valid: minutesWithoutReply >= INACTIVITY_CLOSE_MINUTES
  };
}

/** Línea para el prompt con el dato medido por el sistema. */
export function renderInactivityBlock(info: InactivityCloseInfo | null): string {
  if (!info) return '';
  if (info.valid) {
    return `- DATO MEDIDO POR EL SISTEMA (cierre por inactividad): el último mensaje del cliente fue a las ${info.lastClientTime} y el operador cerró a las ${info.closeTime}: ${info.minutesWithoutReply} minutos sin respuesta del cliente (30 o más). Si la gestión quedó sin finalizar por eso, es un cierre por inactividad válido: NO es Error Crítico (PEC) por no procesar la baja; el cliente debe volver a comunicarse.`;
  }
  if (info.closeMessageMentionsInactivity) {
    return `- DATO MEDIDO POR EL SISTEMA (cierre por inactividad): el operador cerró por falta de respuesta a los ${info.minutesWithoutReply} minutos del último mensaje del cliente (${info.lastClientTime} → ${info.closeTime}), ANTES de los 30 minutos que pide el Glosario.`;
  }
  return '';
}

const PEC_KEYS: [string, string, string][] = [
  ['errorCritico', 'resolucion', 'Resolución'],
  ['errorCritico', 'registroEnSistemas', 'Registro en sistemas'],
  ['errorCritico', 'gestionRelacionada', 'Gestión relacionada']
];

/** Criterios PEC que la IA marcó "Incorrecto" (para pedir revisión si el cierre fue válido). */
export function pecMarkedIncorrect(audit: any): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  for (const [group, key, label] of PEC_KEYS) {
    const status = String(audit?.[group]?.[key]?.status || '').toLowerCase();
    if (status === 'incorrecto') out.push({ key: `${group}.${key}`, label });
  }
  return out;
}
