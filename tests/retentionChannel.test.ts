// Cuadro de retención por canal (WA OUT/CALL out, WA IN, WA ME), detección de canal
// y actualización de la base de promociones guardada. Sin base de datos ni IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  retentionBaseForChannel,
  parseRetentionBase,
  renderChannelPromoBlock,
  enforceChannelBase,
  combo23Obligatorias,
  isBeforeChannelTables
} from '../src/utils/retentionChannel.ts';
import { resolveActivePromosText, promosTextHash } from '../src/utils/promosVersion.ts';
import { OFFICIAL_RETENTION_PROMOS } from '../src/constants/officialKnowledgeBase.ts';
import { normalizeCanalAuditado } from '../server/integrations.ts';
import { detectChannelFromTranscript } from '../src/utils/chatParser.ts';

test('cada canal de la app usa su cuadro', () => {
  assert.equal(retentionBaseForChannel('WhatsApp OUT').base, 'Reten OUT (WA out / CALL out)');
  assert.equal(retentionBaseForChannel('WhatsApp IN').base, 'RETENCIÓN WA IN');
  assert.equal(retentionBaseForChannel('WhatsApp WAme').base, 'RETENCIÓN WA ME');
  for (const c of ['WhatsApp OUT', 'WhatsApp IN', 'WhatsApp WAme']) {
    assert.equal(retentionBaseForChannel(c).inferida, false, c);
  }
  // Canales sin cuadro propio: referencia WA IN, marcada como inferida.
  for (const c of ['Mail', 'Webchat', 'Instagram', 'Facebook y FB Messenger', 'Twitter y Tweets', '']) {
    const d = retentionBaseForChannel(c);
    assert.equal(d.base, 'RETENCIÓN WA IN', c);
    assert.equal(d.inferida, true, c);
  }
});

test('Combo 2 y 3: 3 obligatorias en OUT e IN, 2 en WA ME sin $590 x 6', () => {
  const out = combo23Obligatorias('Reten OUT (WA out / CALL out)');
  const inn = combo23Obligatorias('RETENCIÓN WA IN');
  const me = combo23Obligatorias('RETENCIÓN WA ME');
  assert.equal(out.length, 3);
  assert.deepEqual(out, inn);
  assert.match(out[0], /\$590 x 6/);
  assert.match(out[1], /\$1220 x 9/);
  assert.match(out[2], /\$400 x 9/);
  assert.equal(me.length, 2);
  assert.ok(me.every((t) => !/\$590/.test(t)));
  assert.deepEqual(me, out.slice(1));
});

test('el bloque del prompt nombra el cuadro del canal y sus reglas', () => {
  const me = renderChannelPromoBlock('WhatsApp WAme', '2026-11-15');
  assert.match(me, /Cuadro aplicable: \*\*RETENCIÓN WA ME\*\*/);
  assert.match(me, /2 herramientas obligatorias/);
  assert.match(me, /NO penalices que no la ofrezca/);
  assert.match(me, /50% x 6 y SOLO TARJETA 50% x 4 ya NO son optativas/);

  const out = renderChannelPromoBlock('WhatsApp OUT', '2026-11-15');
  assert.match(out, /Reten OUT \(WA out \/ CALL out\)/);
  assert.match(out, /3 herramientas obligatorias/);
  assert.match(out, /1\) CLARIN\.COM a \$590 x 6/);

  const mail = renderChannelPromoBlock('Mail', '2026-11-15');
  assert.match(mail, /RETENCIÓN WA IN/);
  assert.match(mail, /no tiene cuadro propio/);
});

test('chats anteriores al 01.10.2026 usan el cuadro anterior', () => {
  assert.equal(isBeforeChannelTables('2026-09-30'), true);
  assert.equal(isBeforeChannelTables('2026-10-01'), false);
  assert.equal(isBeforeChannelTables(''), false);
  assert.equal(isBeforeChannelTables('fecha rara'), false);
  const block = renderChannelPromoBlock('WhatsApp WAme', '2026-09-20');
  assert.match(block, /ANTERIOR al 01\.10\.2026/);
  assert.match(block, /Reten OUT desde 01\.04\.2026/);
  assert.doesNotMatch(block, /2 herramientas obligatorias/);
});

test('lee el cuadro que escribió la IA', () => {
  assert.equal(parseRetentionBase('Reten OUT (WA out / CALL out)'), 'Reten OUT (WA out / CALL out)');
  assert.equal(parseRetentionBase('RETENCIÓN WA IN'), 'RETENCIÓN WA IN');
  assert.equal(parseRetentionBase('RETENCIÓN WA ME'), 'RETENCIÓN WA ME');
  assert.equal(parseRetentionBase('Retención WAme'), 'RETENCIÓN WA ME');
  assert.equal(parseRetentionBase('No especificado en la documentación adjunta'), null);
  assert.equal(parseRetentionBase(''), null);
});

test('si la IA usó el cuadro de otro canal, se corrige y se avisa', () => {
  const audit: any = { qaReport: { auditoriaPromociones: { canalBaseAplicada: 'Reten OUT (WA out / CALL out)' } } };
  const r = enforceChannelBase(audit, 'WhatsApp WAme', '2026-11-02');
  assert.equal(r.corregida, true);
  assert.equal(r.usadaPorIA, 'Reten OUT (WA out / CALL out)');
  assert.equal(audit.qaReport.auditoriaPromociones.canalBaseAplicada, 'RETENCIÓN WA ME');

  const ok: any = { qaReport: { auditoriaPromociones: { canalBaseAplicada: 'RETENCIÓN WA IN' } } };
  assert.equal(enforceChannelBase(ok, 'WhatsApp IN').corregida, false);

  // Sin dato de la IA: se completa, sin aviso.
  const empty: any = {};
  const r2 = enforceChannelBase(empty, 'WhatsApp OUT');
  assert.equal(r2.corregida, false);
  assert.equal(empty.qaReport.auditoriaPromociones.canalBaseAplicada, 'Reten OUT (WA out / CALL out)');
});

test('el canal se reconoce como lo escriben los cuadros', () => {
  assert.equal(normalizeCanalAuditado('WA ME'), 'WhatsApp WAme');
  assert.equal(normalizeCanalAuditado('RETENCIÓN WA ME'), 'WhatsApp WAme');
  assert.equal(normalizeCanalAuditado('wame'), 'WhatsApp WAme');
  assert.equal(normalizeCanalAuditado('Reten OUT'), 'WhatsApp OUT');
  assert.equal(normalizeCanalAuditado('Reten OUT (botón) - WA out y CALL out'), 'WhatsApp OUT');
  assert.equal(normalizeCanalAuditado('CALL out'), 'WhatsApp OUT');
  assert.equal(normalizeCanalAuditado('RETENCIÓN WA IN'), 'WhatsApp IN');
  assert.equal(normalizeCanalAuditado('WhatsApp IN'), 'WhatsApp IN');
  assert.equal(normalizeCanalAuditado('Mail'), 'Mail');

  assert.equal(detectChannelFromTranscript('Canal: WA ME\nCliente: hola'), 'WhatsApp WAme');
  assert.equal(detectChannelFromTranscript('Canal: Reten OUT\nCliente: hola'), 'WhatsApp OUT');
  assert.equal(detectChannelFromTranscript('Canal: RETENCIÓN WA IN\nCliente: hola'), 'WhatsApp IN');
});

test('una copia sin editar de la base oficial anterior se reemplaza por la vigente', () => {
  assert.equal(resolveActivePromosText('').source, 'oficial');
  assert.equal(resolveActivePromosText(null).source, 'oficial');
  assert.equal(resolveActivePromosText(OFFICIAL_RETENTION_PROMOS).source, 'oficial');

  const anterior = 'BASE OFICIAL VIEJA\ncon 50% x 6';
  const previas = new Set([promosTextHash(anterior)]);
  const r = resolveActivePromosText(anterior.replace(/\n/g, '\r\n') + '\n', previas);
  assert.equal(r.source, 'oficial-actualizada');
  assert.equal(r.text, OFFICIAL_RETENTION_PROMOS);

  // Si el usuario la editó, se respeta.
  const editada = resolveActivePromosText(anterior + '\nnota propia', previas);
  assert.equal(editada.source, 'personalizada');
  assert.equal(editada.text, anterior + '\nnota propia');
});

test('la base oficial tiene las optativas de Combo 2 y 3 del 01.10.2026', () => {
  const kb = OFFICIAL_RETENTION_PROMOS;
  assert.match(kb, /OPTATIVAS COMBO 2 y 3 — DESDE 01\.10\.2026/);
  assert.match(kb, /SOLO TARJETA \$590 x 6 MESES -> \[Elle Digital \+ 365 Clásica o Plus \+ 2 ADICIONALES\]/);
  assert.match(kb, /YA NO FIGURAN en el cuadro de Combo 2 y 3/);
  assert.match(kb, /CHATS ANTERIORES AL 01\.10\.2026/);
});
