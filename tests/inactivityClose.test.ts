// Cierre por inactividad del cliente: 30 minutos sin respuesta no es PEC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectInactivityClose, renderInactivityBlock, pecMarkedIncorrect } from '../src/utils/inactivityClose.ts';
import { formatNormalizedTranscript } from '../src/utils/chatParser.ts';
import { resolveActiveGlossaryText, promosTextHash } from '../src/utils/promosVersion.ts';
import { OFFICIAL_GLOSSARY_BOT } from '../src/constants/officialKnowledgeBase.ts';

const op = 'Bot - Perez Juan';
const chat = (closeAt: string) =>
  formatNormalizedTranscript(
    [
      '[10:02] Cliente: hola, quiero dar de baja',
      `[10:03] ${op}: Buenos días, ¿me indicás el motivo?`,
      '[10:05] Cliente: por temas de salud',
      `[10:06] ${op}: Te ofrezco Clarin.com a $1220 x 9 meses`,
      `[${closeAt}] ${op}: Debido a la falta de respuesta no se pudo procesar su solicitud. Podés volver a comunicarte.`
    ].join('\n'),
    op
  );

test('35 minutos sin respuesta del cliente: cierre válido', () => {
  const info = detectInactivityClose(chat('10:40'), op);
  assert.ok(info);
  assert.equal(info!.lastClientTime, '10:05');
  assert.equal(info!.minutesWithoutReply, 35);
  assert.equal(info!.valid, true);
  assert.equal(info!.closeMessageMentionsInactivity, true);
  assert.match(renderInactivityBlock(info), /NO es Error Crítico/);
});

test('cerrar a los 10 minutos no es un cierre válido', () => {
  const info = detectInactivityClose(chat('10:15'), op);
  assert.equal(info!.valid, false);
  assert.match(renderInactivityBlock(info), /ANTES de los 30 minutos/);
});

test('pasando la medianoche y chats sin horas', () => {
  const late = formatNormalizedTranscript(`[23:50] Cliente: baja\n[00:25] ${op}: Cierro por falta de respuesta`, op);
  assert.equal(detectInactivityClose(late, op)!.minutesWithoutReply, 35);
  assert.equal(detectInactivityClose(`Cliente: baja\n${op}: chau`, op), null);
  // Si el cliente escribió último, no hay cierre del operador que medir.
  assert.equal(detectInactivityClose(formatNormalizedTranscript(`[10:00] ${op}: hola\n[10:50] Cliente: sigo acá`, op), op), null);
});

test('detecta qué PEC marcó la IA', () => {
  const audit = { errorCritico: { resolucion: { status: 'Incorrecto' }, registroEnSistemas: { status: 'Correcto' } } };
  assert.deepEqual(pecMarkedIncorrect(audit).map((p) => p.key), ['errorCritico.resolucion']);
});

test('el glosario oficial tiene la regla de 30 minutos y la copia vieja se actualiza', () => {
  assert.match(OFFICIAL_GLOSSARY_BOT, /CIERRE POR INACTIVIDAD DEL CLIENTE/);
  assert.match(OFFICIAL_GLOSSARY_BOT, /Pasados 30 minutos de inactividad/);
  assert.doesNotMatch(OFFICIAL_GLOSSARY_BOT, /Pasados 60 minutos/);
  const vieja = 'GLOSARIO VIEJO 60 minutos';
  const r = resolveActiveGlossaryText(vieja, new Set([promosTextHash(vieja)]));
  assert.equal(r.source, 'oficial-actualizada');
  assert.equal(r.text, OFFICIAL_GLOSSARY_BOT);
  assert.equal(resolveActiveGlossaryText(vieja + ' editado', new Set([promosTextHash(vieja)])).source, 'personalizada');
});
