// Utilidades compartidas por las pruebas.
import { AUDIT_CRITERIA } from '../src/utils/learningFeedback.ts';

/** Auditoría mínima con todos los criterios en Correcto. */
export function makeAudit(overrides: Record<string, string> = {}, observaciones: Record<string, string> = {}): any {
  const a: any = {
    errorCritico: {},
    errorNoCritico: {},
    profesionalismo: {},
    conocimientoProcesos: {},
    conocimientoProducto: {},
    conocimientoSistemas: {},
    overallScore: 1,
    transcribedText: '',
    qaReport: { evaluacionGlosario: { erroresDetectados: [], tipoImpactoGeneral: 'Cumple' }, dictamenFinal: 'Aprobado' }
  };
  for (const c of AUDIT_CRITERIA) {
    const [block, key] = c.key.split('.');
    a[block][key] = { status: overrides[c.key] || 'Correcto', observacion: observaciones[c.key] || '' };
  }
  return a;
}

export const hasDb = () => Boolean(process.env.SQL_HOST && process.env.SQL_DB_NAME);

// Las pruebas BORRAN y recrean tablas. Para no tocar datos reales por error, se niegan a
// correr si la base configurada no tiene "test" en el nombre (ej: auditia_test).
if (hasDb() && !/test/i.test(String(process.env.SQL_DB_NAME))) {
  console.error(
    `\n[pruebas] SQL_DB_NAME="${process.env.SQL_DB_NAME}" no parece una base de prueba. ` +
      'Las pruebas borran tablas: usá una base cuyo nombre contenga "test" (ej: SQL_DB_NAME=auditia_test).\n'
  );
  process.exit(1);
}
