// ============================================================================
// Reglas oficiales de Calidad que se aplican DESPUÉS de la IA y de los
// aprendizajes. Ningún antecedente aprendido puede cambiar esta lógica:
// - un criterio PEC en "Incorrecto" => tuvoCritico "Sí", puntaje 0 y dictamen "Reprobado (PEC)";
// - el resto de la grilla se puntúa con applyQualityFlexibilityAndScoring.
// ============================================================================
import type { KeywordRigidityConfig } from '../types';
import { applyQualityFlexibilityAndScoring } from './rigidityScoring';

export function finalizeOfficialScoring(
  auditResponse: any,
  rigidity?: Partial<KeywordRigidityConfig> | null
): { hasCriticalError: boolean } {
  const { hasCriticalError } = applyQualityFlexibilityAndScoring(auditResponse, rigidity);
  auditResponse.tuvoCritico = hasCriticalError ? 'Sí' : 'No';
  auditResponse.figuraEnSistemas =
    auditResponse.figuraEnSistemas === 'No' && hasCriticalError ? 'No' : 'Sí';
  if (!['Bajo', 'Medio', 'Alto', 'Baja Confirmada'].includes(auditResponse.riesgoChurn)) {
    auditResponse.riesgoChurn = hasCriticalError ? 'Alto' : 'Bajo';
  }
  auditResponse.clientePerdido =
    typeof auditResponse.clientePerdido === 'boolean'
      ? auditResponse.clientePerdido
      : auditResponse.riesgoChurn === 'Baja Confirmada';
  return { hasCriticalError };
}
