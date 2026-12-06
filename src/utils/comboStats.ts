// Resultados por combo/producto del cliente: cuántas auditorías fueron favorables y
// cuántas desfavorables. El combo sale del "perfil de cliente detectado" que la IA
// completa en cada auditoría (qaReport.auditoriaPromociones.perfilClienteDetectado),
// agrupado según los cuadros de combos de la Base de Promociones.
import type { StoredAuditSummary } from './auditStorage';

export const COMBO_ORDER = [
  'Clarín.com C1',
  'Clarín.com C2/C3 (365)',
  'Clarín.com (sin combo)',
  'Clarín.com + Olé Digital',
  'Olé Digital / Kiosco Olé',
  'Solo Tarjeta / Elle Digital',
  'Clarín y Olé Papel',
  'Revistas AGEA Papel',
  'Sin combo detectado'
] as const;
export type ComboName = (typeof COMBO_ORDER)[number];

const norm = (s: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Agrupa el texto libre del perfil en uno de los combos de la Base de Promociones. */
export function classifyCombo(perfil: string | null | undefined): ComboName {
  const t = norm(perfil || '');
  if (!t.trim() || /no especificad|no detectad|sin dato|^n\/?a$/.test(t.trim())) return 'Sin combo detectado';
  if (/revista|agea papel|viva|genios|elle papel|ohlala/.test(t)) return 'Revistas AGEA Papel';
  if (/papel|impres|diario/.test(t)) return 'Clarín y Olé Papel';
  if (/elle|solo tarjeta|tarjeta 365 sola|solo 365/.test(t)) return 'Solo Tarjeta / Elle Digital';
  const clarin = /clarin/.test(t);
  const ole = /\bole\b|kiosco ole/.test(t);
  if (clarin && ole) return 'Clarín.com + Olé Digital';
  if (ole) return 'Olé Digital / Kiosco Olé';
  if (clarin || /\bc[123]\b|combo\s*[123]/.test(t)) {
    if (/combo\s*(2|3)|\bc\s*(2|3)\b|365 (clasica|plus)/.test(t)) return 'Clarín.com C2/C3 (365)';
    if (/combo\s*1|\bc\s*1\b/.test(t)) return 'Clarín.com C1';
    return 'Clarín.com (sin combo)';
  }
  return 'Sin combo detectado';
}

/** Favorable: aprobada sin PEC (puntaje >= 85 %). Desfavorable: reprobada o con PEC. */
export function isFavorable(a: StoredAuditSummary): boolean {
  if (a.tuvoCritico === 'Sí') return false;
  const dict = a.fullAudit?.qaReport?.dictamenFinal;
  if (typeof dict === 'string' && dict.trim()) return /^aprobado/i.test(dict.trim());
  return (a.overallScore ?? 0) >= 0.85;
}

export interface ComboRow {
  combo: ComboName;
  total: number;
  favorables: number;
  desfavorables: number;
  favorablePct: number;
  conPec: number;
  /** Promoción ofrecida marcada "Incorrecta" según la Base. */
  promoIncorrecta: number;
  retenidos: number;
  bajas: number;
}

export function computeComboStats(audits: StoredAuditSummary[]): ComboRow[] {
  const map = new Map<ComboName, ComboRow>();
  for (const a of audits) {
    const combo = classifyCombo(a.fullAudit?.qaReport?.auditoriaPromociones?.perfilClienteDetectado);
    const row =
      map.get(combo) ||
      { combo, total: 0, favorables: 0, desfavorables: 0, favorablePct: 0, conPec: 0, promoIncorrecta: 0, retenidos: 0, bajas: 0 };
    row.total++;
    if (isFavorable(a)) row.favorables++;
    else row.desfavorables++;
    if (a.tuvoCritico === 'Sí') row.conPec++;
    if (/^incorrect/i.test(String(a.fullAudit?.qaReport?.auditoriaPromociones?.estadoSegunBase || ''))) row.promoIncorrecta++;
    if (a.clientePerdido || a.riesgoChurn === 'Baja Confirmada') row.bajas++;
    else row.retenidos++;
    map.set(combo, row);
  }
  return COMBO_ORDER.filter((c) => map.has(c)).map((c) => {
    const r = map.get(c)!;
    r.favorablePct = r.total ? Math.round((r.favorables / r.total) * 1000) / 10 : 0;
    return r;
  });
}
