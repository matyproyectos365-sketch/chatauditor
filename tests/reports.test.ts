// Prueba de humo de los reportes existentes (historial, métricas, churn mensual y PDF).
// Corre en Node con un localStorage en memoria; no prueba la pantalla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAudit } from './helpers.ts';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear()
};

const { saveAuditToStorage, computeMetricsSummary, computeMonthlyChurnStats, deriveTuvoCritico } = await import('../src/utils/auditStorage.ts');
const { buildAuditPDF } = await import('../src/utils/pdfExport.ts');

const audit = () => ({
  ...makeAudit({ 'errorCritico.resolucion': 'Incorrecto' }),
  operadorAuditado: 'Operador Prueba',
  fechaConversacion: '2026-11-15',
  horaConversacion: '10:00',
  linkConversacion: '',
  canalAuditado: 'WhatsApp IN',
  motivoAuditoria: 'Prueba',
  empresaAuditora: 'Agea',
  auditor: 'Calidad',
  dniCliente: '00111222',
  overallScore: 0,
  tuvoCritico: 'Sí',
  riesgoChurn: 'Baja Confirmada',
  clientePerdido: true
});

test('historial: guarda la auditoría y deriva PEC', () => {
  const list = saveAuditToStorage(audit() as any);
  const saved = list.find((a: any) => a.operadorAuditado === 'Operador Prueba');
  assert.ok(saved);
  assert.equal(saved!.tuvoCritico, 'Sí');
  assert.equal(deriveTuvoCritico(audit() as any), 'Sí');
});

test('métricas por sección y churn mensual', () => {
  const m = computeMetricsSummary(audit() as any);
  assert.equal(typeof m, 'object');
  const churn = computeMonthlyChurnStats([{ ...(audit() as any), id: 'x' }], '2026-11');
  assert.equal(churn.clientesEnElMes, 1);
  assert.equal(churn.clientesPerdidosMes, 1);
  assert.equal(churn.churnRatePct, 100);
});

test('PDF del dictamen se genera y no lleva el DNI en el nombre', () => {
  const { doc, filename } = buildAuditPDF(
    audit() as any,
    { crit: 0, noCrit: 100, prof: 100, proc: 100, prod: 100, sist: 100, hasCriticalError: true },
    [{ name: 'Resolución', section: 'Error crítico', item: { status: 'Incorrecto', observacion: 'x' } }]
  );
  const bytes = doc.output('arraybuffer') as ArrayBuffer;
  assert.ok(bytes.byteLength > 1000);
  assert.doesNotMatch(filename, /00111222/);
});
