/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BinaryStatus = 'Correcto' | 'Incorrecto';
export type RelatedManagementStatus = 'Correcto' | 'Incorrecto' | 'N/A';
export type SLAStatus =
  | 'Correcto'
  | 'Tiempo primer respuesta (incorrecta)'
  | 'Tiempo promedio de respuesta (incorrecta)'
  | 'Tiempo de cierre por inactividad la sesión (incorrecta)';

export type AnyAuditStatus = BinaryStatus | RelatedManagementStatus | SLAStatus;

export type AuditStrictnessMode = 'ESTRICTA' | 'EQUILIBRADA' | 'FLEXIBLE';

export interface KeywordRigidityConfig {
  criticalKeywords: string[];
  improvementKeywords: string[];
  sensitiveAlertKeywords?: string[];
  notifyOnSensitiveTopics?: boolean;
  strictnessMode: AuditStrictnessMode;
  flexibilityThreshold: number;
  aiSensitivityThreshold?: number; // 0.0 (máxima flexibilidad / OM) a 1.0 (máxima rigurosidad / PEC)
}

export interface RigidityAppliedSummary {
  strictnessMode: AuditStrictnessMode;
  flexibilityThreshold: number;
  aiSensitivityThreshold?: number;
  matchedCriticalKeywords: string[];
  matchedImprovementKeywords: string[];
  matchedSensitiveAlertKeywords?: string[];
}

export type AuditSeverity = 'OK' | 'ADVERTENCIA' | 'FALLO';

export interface AuditCriterion<T extends string = BinaryStatus> {
  status: T;
  observacion: string;
  severity?: AuditSeverity;
  /** Cita literal del chat (o "OMISIÓN: ...") que sostiene la decisión. */
  evidencia?: string;
  confianza?: 'alta' | 'media' | 'baja';
}

export interface GlossaryInconsistency {
  term: string;
  expectedDefinitionOrPolicy: string;
  detectedUsage: string;
  inconsistencyType: 'USO_INCORRECTO' | 'OMISION' | 'INFORMACION_ERRONEA' | 'PROMO_NO_AUTORIZADA' | string;
  severity: 'CRITICA' | 'MODERADA' | 'LEVE' | string;
  explanation: string;
}

export type YesNoStatus = 'Sí' | 'No';
export type ChurnRiskLevel = 'Bajo' | 'Medio' | 'Alto' | 'Baja Confirmada';

export interface ChatAuditMetadata {
  operadorAuditado: string;
  fechaConversacion: string;
  horaConversacion: string;
  linkConversacion: string;
  canalAuditado: string;
  motivoAuditoria: string;
  empresaAuditora: string;
  auditor: string;
  dniCliente: string;
  tuvoCritico?: YesNoStatus;
  figuraEnSistemas?: YesNoStatus;
  riesgoChurn?: ChurnRiskLevel;
  clientePerdido?: boolean;
  clientesEnElMes?: number;
  clientesPerdidosMes?: number;
  churnRatePct?: number;
}

export interface ChatAudit extends ChatAuditMetadata {
  // 1. PRECISIÓN ERROR CRÍTICO
  errorCritico: {
    resolucion: AuditCriterion<BinaryStatus>;
    registroEnSistemas: AuditCriterion<BinaryStatus>;
    gestionRelacionada: AuditCriterion<RelatedManagementStatus>;
  };

  // 2. PRECISIÓN ERROR NO CRÍTICO
  errorNoCritico: {
    saludoInicial: AuditCriterion<BinaryStatus>;
    resumen: AuditCriterion<BinaryStatus>;
    despedida: AuditCriterion<BinaryStatus>;
    sla: AuditCriterion<SLAStatus>;
  };

  // 3. PROFESIONALISMO
  profesionalismo: {
    predisposicion: AuditCriterion<BinaryStatus>;
    manejoDeTransaccion: AuditCriterion<BinaryStatus>;
    maltratoAlCliente: AuditCriterion<BinaryStatus>;
    cordialidad: AuditCriterion<BinaryStatus>;
    ortografia: AuditCriterion<BinaryStatus>;
    incitaALaBaja: AuditCriterion<BinaryStatus>;
  };

  // 4. CONOCIMIENTO DE PROCESOS
  conocimientoProcesos: {
    informacionPlazosFacturacion: AuditCriterion<BinaryStatus>;
    gestionDeRetencion: AuditCriterion<BinaryStatus>;
    gestionDeResolucion: AuditCriterion<BinaryStatus>;
  };

  // 5. CONOCIMIENTO DE PRODUCTO
  conocimientoProducto: {
    informacionDeProducto: AuditCriterion<BinaryStatus>;
    precioDeProducto: AuditCriterion<BinaryStatus>;
  };

  // 6. CONOCIMIENTO DE SISTEMAS
  conocimientoSistemas: {
    webcall: AuditCriterion<BinaryStatus>;
    crm: AuditCriterion<BinaryStatus>;
    whatsapp: AuditCriterion<RelatedManagementStatus>;
    intranet: AuditCriterion<BinaryStatus>;
  };

  overallScore: number;
  transcribedText?: string;
  sourceType?: 'TEXT' | 'FILE' | 'IMAGE' | 'PDF';
  coaching?: {
    strengths: string[];
    weaknesses: string[];
    actionItems: string[];
    summary: string;
  };
  sentimentTimeline?: {
    timestamp: string;
    operatorSentiment: number; // 1 to 5
    customerMood: number; // 1 to 5
    shortSummary: string;
  }[];
  glossaryAnalysis?: {
    glossaryTermsUsed: string[];
    inconsistencies: GlossaryInconsistency[];
    summary: string;
  };
  systemCrossCheck?: {
    sourcesAnalyzed: string[];
    summary: string;
    discrepancies: {
      system: string;
      criterionRelated: string;
      severity: 'CRITICA' | 'MODERADA' | 'OK' | string;
      finding: string;
      expectedFromSystem: string;
      reportedInChat: string;
    }[];
  };
  qaReport?: QARetentionReport;
  rigidityApplied?: RigidityAppliedSummary;
  llmProviderUsed?: LlmProviderId;
  autonomousBatchId?: string;
  aiUsage?: AiUsageCostRecord;
  /** Casos de autoalimentación que se usaron como referencia en esta auditoría. */
  trainingExamplesUsed?: TrainingExampleUsage[];
  /** Referencia de esta auditoría en el servidor (respuesta original de la IA guardada en Postgres). */
  auditRef?: string;
  /** Identificador con el que está guardada en la base (lo pone la lista de auditorías guardadas). */
  storedId?: string;
  /** Aprendizajes aprobados que se usaron como antecedente. */
  learningUsed?: { id: string; criterio: string; similarity: number }[];
  /** Puntos que conviene que revise una persona (evidencia no verificada, contradicciones, baja confianza). */
  revisionHumana?: import('./utils/evidenceCheck').HumanReviewFlags;
}

export interface AiUsageCostRecord {
  provider: LlmProviderId;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface DailyBudgetStatus {
  date: string;
  maxDailyBudgetUsd: number;
  estimatedDailySpendUsd: number;
  usagePct: number;
  remainingUsd: number;
  auditsCountToday: number;
  totalInputTokensToday: number;
  totalOutputTokensToday: number;
  alertThresholdPct: number;
  isWarning80Pct: boolean;
  isExceeded100Pct: boolean;
}

export type LlmProviderId = 'gemini' | 'copilot';

export interface LlmProviderStatus {
  id: LlmProviderId;
  name: string;
  description: string;
  configured: boolean;
  model: string;
  envVars: string[];
  endpointHost?: string;
}

export type AutonomousSamplingMode = 'PERCENTAGE' | 'STATISTICAL' | 'FIXED';

export interface AutonomousConfig {
  enabled: boolean;
  provider: LlmProviderId;
  fallbackToGemini: boolean;
  samplingMode: AutonomousSamplingMode;
  dailyPercentage: number;
  fixedDailyQuota: number;
  minDailyAudits: number;
  maxDailyAudits: number;
  intervalMinutes: number;
  estimatedDailyVolume: number;
  stratifiedByOperator: boolean;
  injectLearnedBackup: boolean;
  maxDailyBudgetUsd: number;
}

export interface AutonomousBatchItem {
  sessionId: string;
  operadorAuditado: string;
  canalAuditado: string;
  status: 'audited' | 'failed';
  overallScore?: number;
  dictamen?: string;
  providerUsed?: LlmProviderId;
  error?: string;
  audit?: ChatAudit;
}

export interface AutonomousBatchProgress {
  runId: string;
  startedAt: string;
  trigger: 'manual' | 'scheduled';
  processedCount: number;
  totalToProcess: number;
  currentSessionId?: string;
}

export interface AutonomousRunRecord {
  runId: string;
  startedAt: string;
  finishedAt: string;
  trigger: 'manual' | 'scheduled';
  providerUsed: LlmProviderId;
  totalDailyPool: number;
  calculatedDailyQuota: number;
  sampledCount: number;
  auditedCount: number;
  failedCount: number;
  items: AutonomousBatchItem[];
  sourceNote: string;
  budgetStatus?: DailyBudgetStatus;
  pausedByBudget?: boolean;
}

export type TrainingVerdict = 'APROBADO_OK' | 'CON_MEJORAS_OM' | 'REPROBADO_PEC';

export interface TrainingChatExample {
  id: string;
  createdAt: string;
  title: string;
  canalAuditado: string;
  verdict: TrainingVerdict;
  category: string;
  chatTranscript: string;
  whatIsOk: string;
  whatIsNotOk: string;
  active: boolean;
  sourceType?: 'TEXT' | 'FILE' | 'IMAGE' | 'PDF';
  /** Estados por criterio que devolvió la IA (clave "bloque.criterio"). Solo si vino de una auditoría con IA. */
  aiCriteria?: Record<string, string>;
  /** Estados por criterio tal como los dejó el auditor humano. */
  humanCriteria?: Record<string, string>;
  /** Criterios donde el auditor corrigió a la IA, con su motivo. */
  corrections?: CriterionCorrection[];
}

export interface CriterionCorrection {
  key: string;
  label: string;
  aiStatus: string;
  humanStatus: string;
  humanNote?: string;
}

/** Ejemplo de entrenamiento que el servidor eligió para una auditoría concreta. */
export interface TrainingExampleUsage {
  id: string;
  title: string;
  relevance: number;
}

export interface LearnedInsightEntry {
  category: 'CRITICAL_PATTERN' | 'IMPROVEMENT_PATTERN' | 'PROMO_RULE' | 'COACHING_STRENGTH';
  title: string;
  detail: string;
  frequency: number;
}

export interface KnowledgeBackupSnapshot {
  version: string;
  createdAt: string;
  sourceEngine: LlmProviderId;
  glossaryText: string;
  promosText: string;
  keywordRigidity: KeywordRigidityConfig;
  learnedLessons: LearnedInsightEntry[];
  trainingExamples?: TrainingChatExample[];
  auditsAnalyzedCount: number;
  avgHistoricalScorePct: number;
  notes?: string;
  storedAudits?: unknown[];
}

export interface QARetentionReport {
  resumenGestion: string;
  auditoriaPromociones: {
    canalBaseAplicada: string;
    perfilClienteDetectado: string;
    promocionOfrecida: string;
    estadoSegunBase: 'Correcta' | 'Incorrecta' | 'No aplica' | string;
    justificacion: string;
  };
  evaluacionGlosario: {
    erroresDetectados: {
      nombreExactoError: string;
      tipoImpacto:
        | 'Error Crítico (PEC)'
        | 'Error No Crítico'
        | 'Advertencia (Calidad)'
        | 'Cumple'
        | string;
      puntajeDescontado?: string;
      fragmentoEvidencia: string;
      justificacionGlosario: string;
    }[];
    tipoImpactoGeneral:
      | 'Error Crítico (PEC)'
      | 'Error No Crítico'
      | 'Advertencia (Calidad)'
      | 'Cumple'
      | string;
  };
  dictamenFinal: 'Aprobado' | 'Reprobado (PEC)' | 'Reprobado' | string;
  justificacionDictamen: string;
}

export interface IntegrationConnectorStatus {
  id: 'botmaker' | 'crm1' | 'crm2';
  name: string;
  role: string;
  configured: boolean;
  envVars: string[];
  capabilities: string[];
}

export interface ExternalSystemsContext {
  fetchedAt?: string;
  botmaker?: {
    sessionId?: string;
    channel?: string;
    operatorName?: string;
    firstResponseSeconds?: number;
    avgResponseSeconds?: number;
    closedByInactivity?: boolean;
    tags?: string[];
    transcript?: string;
    rawPayload?: Record<string, unknown>;
  };
  crm1?: {
    systemName?: string;
    dniCliente?: string;
    accountStatus?: string;
    subscriptionPlan?: string;
    ctrNumber?: string;
    typification?: string;
    openClaims?: string[];
    lastNotes?: string;
    rawPayload?: Record<string, unknown>;
  };
  crm2?: {
    systemName?: string;
    dniCliente?: string;
    billingCycleDay?: number;
    currentMonthlyPrice?: number;
    hasRejectedDebit?: boolean;
    paymentMethod?: string;
    appliedRetentionOffer?: string;
    eligibleMaxDiscount?: string;
    rawPayload?: Record<string, unknown>;
  };
}

