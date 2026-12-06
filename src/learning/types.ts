import type { OutcomeType } from './features';

export type LearningStatus = 'pendiente' | 'aprobado' | 'rechazado' | 'observacion' | 'desactivado';
export type LearningOrigin = 'auditor' | 'sugerencia_sistema';
export type CaseSplit = 'entrenamiento' | 'prueba';

export const LEARNING_STATUS_LABELS: Record<LearningStatus, string> = {
  pendiente: 'Pendiente de aprobación',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  observacion: 'En observación',
  desactivado: 'Desactivado'
};

export const DEFAULT_FORMULARIO = 'BOT - Solicitud de baja';

/** Una conversación auditada por Gemini y revisada por Calidad. */
export interface LearningCase {
  id: string;
  auditRef: string | null;
  chatTranscript: string;
  canal: string;
  formulario: string;
  tipoGestion: string;
  geminiCriteria: Record<string, string>;
  referenceCriteria: Record<string, string>;
  geminiScore: number | null;
  referenceScore: number | null;
  geminiPec: boolean | null;
  referencePec: boolean | null;
  geminiDictamen: string | null;
  referenceDictamen: string | null;
  split: CaseSplit;
  createdBy: string;
  createdAt: string;
}

/** Un aprendizaje: la corrección de UN criterio en UN caso (o un patrón sugerido). */
export interface LearningEntry {
  id: string;
  caseId: string | null;
  criterio: string;
  tipoResultado: OutcomeType;
  geminiStatus: string;
  geminiObservacion: string;
  auditorStatus: string;
  justificacion: string;
  evidencia: string;
  reglaGlosario: string;
  canal: string;
  formulario: string;
  tipoGestion: string;
  chatExcerpt: string;
  origen: LearningOrigin;
  estado: LearningStatus;
  version: number;
  conflictoCon: string[];
  patternKey: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface LearningVersion {
  entryId: string;
  version: number;
  action: string;
  actor: string;
  note: string | null;
  snapshot: LearningEntry;
  createdAt: string;
}

/** Lo que Calidad cargó para un criterio al corregir una auditoría. */
export interface CriterionReview {
  status: string;
  observacion?: string;
  justificacion?: string;
  evidencia?: string;
  reglaGlosario?: string;
  excepcionAutorizada?: boolean;
}
