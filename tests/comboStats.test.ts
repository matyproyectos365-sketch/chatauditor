// Tablero por combo: agrupación del perfil detectado y conteo favorable/desfavorable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyCombo, computeComboStats, isFavorable } from '../src/utils/comboStats.ts';

test('agrupa el perfil que detecta la IA en los combos de la Base de Promociones', () => {
  const cases: [string, string][] = [
    ['Clarin.com Combo 2/3 (365 Clásica)', 'Clarín.com C2/C3 (365)'],
    ['Clarin.com C1 - Precio Lista', 'Clarín.com C1'],
    ['Clarín.com C3 + 365 Plus', 'Clarín.com C2/C3 (365)'],
    ['Clarín.com', 'Clarín.com (sin combo)'],
    ['Clarín + Olé Digital C1 combo', 'Clarín.com + Olé Digital'],
    ['Kiosco Olé mensual', 'Olé Digital / Kiosco Olé'],
    ['Solo Tarjeta 365 (Elle Digital)', 'Solo Tarjeta / Elle Digital'],
    ['Clarín Papel fin de semana', 'Clarín y Olé Papel'],
    ['Revista Viva papel', 'Revistas AGEA Papel'],
    ['No especificado en la documentación adjunta', 'Sin combo detectado'],
    ['', 'Sin combo detectado']
  ];
  for (const [perfil, combo] of cases) assert.equal(classifyCombo(perfil), combo, perfil);
});

const audit = (perfil: string, opts: { score?: number; pec?: boolean; dictamen?: string; promo?: string; baja?: boolean } = {}): any => ({
  overallScore: opts.score ?? 0.9,
  tuvoCritico: opts.pec ? 'Sí' : 'No',
  clientePerdido: Boolean(opts.baja),
  fullAudit: { qaReport: { dictamenFinal: opts.dictamen, auditoriaPromociones: { perfilClienteDetectado: perfil, estadoSegunBase: opts.promo || 'Correcta' } } }
});

test('favorable = aprobada sin PEC; desfavorable = reprobada o con PEC', () => {
  assert.equal(isFavorable(audit('x', { dictamen: 'Aprobado' })), true);
  assert.equal(isFavorable(audit('x', { dictamen: 'Reprobado' })), false);
  assert.equal(isFavorable(audit('x', { dictamen: 'Aprobado', pec: true })), false);
  assert.equal(isFavorable(audit('x', { score: 0.8 })), false); // sin dictamen: por puntaje
  assert.equal(isFavorable({ overallScore: 0.9 } as any), true); // auditorías viejas sin detalle
});

test('cuenta por combo, en el orden de la Base, con PEC, promo incorrecta y bajas', () => {
  const rows = computeComboStats([
    audit('Clarin.com C1', { dictamen: 'Aprobado' }),
    audit('Clarin.com C1', { dictamen: 'Reprobado (PEC)', pec: true, promo: 'Incorrecta', baja: true }),
    audit('Clarin.com Combo 2', { dictamen: 'Aprobado' }),
    { overallScore: 0.5 } as any
  ]);
  assert.deepEqual(rows.map((r) => r.combo), ['Clarín.com C1', 'Clarín.com C2/C3 (365)', 'Sin combo detectado']);
  const c1 = rows[0];
  assert.deepEqual(
    [c1.total, c1.favorables, c1.desfavorables, c1.favorablePct, c1.conPec, c1.promoIncorrecta, c1.retenidos, c1.bajas],
    [2, 1, 1, 50, 1, 1, 1, 1]
  );
  assert.equal(rows[2].desfavorables, 1);
});
