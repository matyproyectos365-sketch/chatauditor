// ============================================================================
// Qué cuadro de retención corresponde según el canal auditado.
//
// Desde el 01.10.2026 hay tres cuadros por canal: Reten OUT (botón — WA out y
// CALL out), RETENCIÓN WA IN y RETENCIÓN WA ME. Son iguales para Clarin.com C1
// ("viene con precio lista" / "viene con promo") y difieren en Clarin.com
// Combo 2 y 3: OUT e IN tienen 3 obligatorias; WA ME tiene 2 (sin $590 x 6).
// Para el resto de los productos se usan los cuadros habituales en los 3.
//
// Este módulo decide el cuadro en código (no lo deja librado a la IA), arma el
// bloque que va al prompt y corrige el dato si la IA usó otro cuadro.
// ============================================================================

export type RetentionBase = 'Reten OUT (WA out / CALL out)' | 'RETENCIÓN WA IN' | 'RETENCIÓN WA ME';

export const RETENTION_BASES: RetentionBase[] = [
  'Reten OUT (WA out / CALL out)',
  'RETENCIÓN WA IN',
  'RETENCIÓN WA ME'
];

/** Desde esta fecha rigen los cuadros por canal (WA OUT / WA IN / WA ME). */
export const CHANNEL_TABLES_SINCE = '2026-10-01';

export interface ChannelBaseDecision {
  base: RetentionBase;
  /** true cuando el canal no tiene cuadro propio (Mail, Webchat, redes) y se toma WA IN como referencia. */
  inferida: boolean;
  /** true cuando el chat es anterior al 01.10.2026 y rige el cuadro anterior. */
  cuadroAnterior: boolean;
}

/** Mapea el canal normalizado de la app (CANALES_LIST) al cuadro de retención. */
export function retentionBaseForChannel(canal: string | undefined | null, fecha?: string | null): ChannelBaseDecision {
  const c = String(canal || '').toLowerCase();
  const cuadroAnterior = isBeforeChannelTables(fecha);
  if (/wame|wa[\s._-]*me\b|whatsapp[\s._-]*me\b/.test(c)) return { base: 'RETENCIÓN WA ME', inferida: false, cuadroAnterior };
  if (/\bout\b|call[\s_-]*out|bot[oó]n/.test(c)) return { base: 'Reten OUT (WA out / CALL out)', inferida: false, cuadroAnterior };
  if (/whatsapp[\s_-]*in\b|\bwa[\s_-]*in\b/.test(c)) return { base: 'RETENCIÓN WA IN', inferida: false, cuadroAnterior };
  return { base: 'RETENCIÓN WA IN', inferida: true, cuadroAnterior };
}

export function isBeforeChannelTables(fecha?: string | null): boolean {
  const m = String(fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return false;
  return `${m[1]}-${m[2]}-${m[3]}` < CHANNEL_TABLES_SINCE;
}

/** Interpreta el texto libre que devuelve la IA en canalBaseAplicada. */
export function parseRetentionBase(text: unknown): RetentionBase | null {
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return null;
  if (/\bwa[\s._-]*me\b|wame/.test(t)) return 'RETENCIÓN WA ME';
  if (/\bout\b|call[\s_-]*out|bot[oó]n/.test(t)) return 'Reten OUT (WA out / CALL out)';
  if (/\bwa[\s_-]*in\b|whatsapp[\s_-]*in\b/.test(t)) return 'RETENCIÓN WA IN';
  return null;
}

const COMBO23_OBLIGATORIAS: Record<RetentionBase, string[]> = {
  'Reten OUT (WA out / CALL out)': [
    'CLARIN.COM a $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB',
    'CLARIN.COM a $1220 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB',
    'CLARIN.COM a $400 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB'
  ],
  'RETENCIÓN WA IN': [
    'CLARIN.COM a $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB',
    'CLARIN.COM a $1220 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB',
    'CLARIN.COM a $400 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB'
  ],
  'RETENCIÓN WA ME': [
    'CLARIN.COM a $1220 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB',
    'CLARIN.COM a $400 x 9 MESES + 365 Clásica o Plus + BONIF. 100% ABONO SUSCRIPTOR x 9 meses + REVENTA DEL CLUB'
  ]
};

export function combo23Obligatorias(base: RetentionBase): string[] {
  return COMBO23_OBLIGATORIAS[base].slice();
}

/** Bloque para el prompt: deja fijo qué cuadro aplicar en esta auditoría. */
export function renderChannelPromoBlock(canal: string, fecha?: string | null): string {
  const d = retentionBaseForChannel(canal, fecha);
  const lines: string[] = [];
  lines.push('====================================================');
  lines.push('CUADRO DE RETENCIÓN QUE CORRESPONDE A ESTE CANAL (DECIDIDO POR EL SISTEMA)');
  lines.push('====================================================');
  lines.push(`- Canal auditado: "${canal}". Cuadro aplicable: **${d.base}**.${d.inferida ? ' (Este canal no tiene cuadro propio: se toma RETENCIÓN WA IN como referencia.)' : ''}`);
  lines.push(`- En "qaReport.auditoriaPromociones.canalBaseAplicada" devolvé exactamente "${d.base}". No evalúes con el cuadro de otro canal.`);
  if (d.cuadroAnterior) {
    lines.push('- La conversación es ANTERIOR al 01.10.2026: para Clarin.com Combo 2 y 3 rige el cuadro Reten OUT desde 01.04.2026 (ver "VIGENCIA — CHATS ANTERIORES AL 01.10.2026" en la Base). Los Segmentos A/B de Clarin.com C1 y la diferencia de WA ME todavía no regían: no penalices por no seguirlos.');
    return lines.join('\n');
  }
  lines.push('- Clarin.com C1 (mensual con o sin Tarjeta Virtual, anual, Clarín Digital mensual): las herramientas son IGUALES en los 3 canales.');
  lines.push('  * Viene con PRECIO LISTA: 1) CLARIN.COM $1220 x 9 + Tarjeta Virtual (o sin credencial) + Reventa de producto; 2) CLARIN.COM $400 x 9 + Tarjeta Virtual (o sin credencial).');
  lines.push('  * Viene con PROMO: 1) CLARIN.COM $400 x 9 + Tarjeta Virtual (o sin credencial) + Reventa de producto; 2) CLARIN.COM $250 x 9 + Tarjeta Virtual (o sin credencial).');
  lines.push('  * En ambos, la 2da obligatoria se puede saltear si el cliente dice que no le interesa el contenido de Clarín; mínimo 1 optativa.');
  const obligatorias = COMBO23_OBLIGATORIAS[d.base];
  lines.push(`- Clarin.com Combo 2 y 3 en ${d.base}: ${obligatorias.length} herramientas obligatorias, en este orden:`);
  obligatorias.forEach((o, i) => lines.push(`  ${i + 1}) ${o}`));
  if (d.base === 'RETENCIÓN WA ME') {
    lines.push('  * En WA ME la herramienta "CLARIN.COM $590 x 6 + 365 + Abono Suscriptor" NO forma parte del cuadro: NO penalices que no la ofrezca. Ofrecerla en WA ME es una herramienta fuera del cuadro de este canal.');
  } else {
    lines.push('  * En este canal omitir la 1ra obligatoria ($590 x 6 + 365 + Abono) o alterar el orden es un desvío de escalonamiento (salvo las excepciones de la Base: insistencia de baja más de 2-3 veces o mención legal).');
  }
  lines.push('  * Optativas de Combo 2 y 3 (mínimo 1): las del cuadro desde 01.10.2026. CLARIN.COM 50% x 6 y SOLO TARJETA 50% x 4 ya NO son optativas de Combo 2 y 3.');
  lines.push('- Resto de los productos/combos (Clarín+Olé Digital, Solo Tarjeta/Elle, Olé Digital, Papel, Revistas): cuadros habituales; el canal no cambia esas herramientas.');
  return lines.join('\n');
}

/**
 * Después de la IA: deja canalBaseAplicada con el cuadro que corresponde al canal.
 * Si la IA había usado otro cuadro, devuelve el cuadro que usó para avisar a una persona.
 */
export function enforceChannelBase(audit: any, canal: string, fecha?: string | null): { decision: ChannelBaseDecision; usadaPorIA: RetentionBase | null; corregida: boolean } {
  const decision = retentionBaseForChannel(canal, fecha);
  if (!audit || typeof audit !== 'object') return { decision, usadaPorIA: null, corregida: false };
  if (!audit.qaReport || typeof audit.qaReport !== 'object') audit.qaReport = {};
  const ap = audit.qaReport.auditoriaPromociones && typeof audit.qaReport.auditoriaPromociones === 'object'
    ? audit.qaReport.auditoriaPromociones
    : (audit.qaReport.auditoriaPromociones = {});
  const usadaPorIA = parseRetentionBase(ap.canalBaseAplicada);
  const corregida = usadaPorIA !== null && usadaPorIA !== decision.base;
  ap.canalBaseAplicada = decision.base;
  return { decision, usadaPorIA, corregida };
}
