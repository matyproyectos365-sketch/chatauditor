// La auditoría con Gemini usa temperatura baja y semilla fija: mismo chat, mismo formulario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiAuditSampling } from '../server/llmProvider.ts';

test('por defecto: temperatura 0.1 y semilla fija', () => {
  assert.deepEqual(geminiAuditSampling({}), { temperature: 0.1, seed: 2026 });
});

test('se puede ajustar por variables de entorno', () => {
  assert.deepEqual(geminiAuditSampling({ GEMINI_AUDIT_TEMPERATURE: '0', GEMINI_AUDIT_SEED: '7' }), { temperature: 0, seed: 7 });
  assert.deepEqual(geminiAuditSampling({ GEMINI_AUDIT_SEED: '' }), { temperature: 0.1 });
  // Valores inválidos vuelven al valor seguro.
  assert.deepEqual(geminiAuditSampling({ GEMINI_AUDIT_TEMPERATURE: 'alta', GEMINI_AUDIT_SEED: 'x' }), { temperature: 0.1 });
  assert.deepEqual(geminiAuditSampling({ GEMINI_AUDIT_TEMPERATURE: '5' }), { temperature: 0.1, seed: 2026 });
});
