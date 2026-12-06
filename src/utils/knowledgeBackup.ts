import type {
  KeywordRigidityConfig,
  KnowledgeBackupSnapshot,
  LearnedInsightEntry,
  LlmProviderId,
  TrainingChatExample
} from '../types';
import {
  loadStoredAudits,
  saveAuditToStorage,
  StoredAuditSummary
} from './auditStorage';
import {
  loadTrainingExamples,
  mergeTrainingExamples,
  sanitizeTrainingExample,
  saveTrainingExamples,
  trainingExamplesToLearnedLessons
} from './trainingExamples';

const KNOWLEDGE_BACKUP_KEY = 'auditia_knowledge_backup_v1';

export function distillLearnedInsightsFromAudits(
  audits: StoredAuditSummary[] = loadStoredAudits(),
  trainingExamples: TrainingChatExample[] = loadTrainingExamples()
): {
  learnedLessons: LearnedInsightEntry[];
  auditsAnalyzedCount: number;
  avgHistoricalScorePct: number;
} {
  const trainedLessons = trainingExamplesToLearnedLessons(trainingExamples);
  if (!audits || audits.length === 0) {
    return {
      learnedLessons: trainedLessons,
      auditsAnalyzedCount: 0,
      avgHistoricalScorePct: 100
    };
  }

  const criticalMap = new Map<string, { detail: string; count: number }>();
  const improvementMap = new Map<string, { detail: string; count: number }>();
  const promoMap = new Map<string, { detail: string; count: number }>();
  const strengthMap = new Map<string, { detail: string; count: number }>();

  let scoreSum = 0;

  for (const audit of audits) {
    scoreSum += (audit.overallScore || 0) * 100;

    const addPattern = (
      map: Map<string, { detail: string; count: number }>,
      title: string,
      detail: string
    ) => {
      const cleanTitle = title.trim().slice(0, 90);
      if (!cleanTitle) return;
      const existing = map.get(cleanTitle);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(cleanTitle, { detail: detail.trim().slice(0, 220), count: 1 });
      }
    };

    if (audit.errorCritico?.resolucion?.status === 'Incorrecto') {
      addPattern(
        criticalMap,
        'PEC Resolución — Error comercial/retención',
        audit.errorCritico.resolucion.observacion || 'Verificar matriz vigente antes de ofrecer.'
      );
    }
    if (audit.errorCritico?.registroEnSistemas?.status === 'Incorrecto') {
      addPattern(
        criticalMap,
        'PEC Registro en Sistemas — CTR / Tipificación / Clarín Digital',
        audit.errorCritico.registroEnSistemas.observacion ||
          'Confirmar CTR, baja de Clarín Digital y alta como Clarín.com.'
      );
    }
    if (audit.errorCritico?.gestionRelacionada?.status === 'Incorrecto') {
      addPattern(
        criticalMap,
        'PEC Gestión Relacionada — Deuda / Medios de pago',
        audit.errorCritico.gestionRelacionada.observacion ||
          'Informar monto y medios de pago cuando corresponda.'
      );
    }

    const full = audit.fullAudit;
    if (full?.qaReport?.auditoriaPromociones?.estadoSegunBase?.toLowerCase() === 'incorrecta') {
      addPattern(
        promoMap,
        `Promo observada (${full.qaReport.auditoriaPromociones.canalBaseAplicada || 'BOT'})`,
        full.qaReport.auditoriaPromociones.justificacion ||
          full.qaReport.auditoriaPromociones.promocionOfrecida ||
          'Verificar escalonamiento obligatorio.'
      );
    }

    if (Array.isArray(full?.coaching?.weaknesses)) {
      for (const w of full.coaching.weaknesses.slice(0, 3)) {
        addPattern(improvementMap, w, w);
      }
    }

    if (Array.isArray(full?.coaching?.strengths)) {
      for (const s of full.coaching.strengths.slice(0, 2)) {
        addPattern(strengthMap, s, s);
      }
    }
  }

  // Always embed core consolidated rules learned with Gemini
  const consolidatedCoreLessons: LearnedInsightEntry[] = [
    {
      category: 'PROMO_RULE',
      title: 'Cláusula precio de lista vigente -> Oportunidad de mejora (Sin descuento)',
      detail:
        'Si se omite "finalizado el plazo de promoción abonará precio de lista vigente", cargar exclusivamente como Oportunidad de mejora sin marcar Incorrecto ni PEC.',
      frequency: audits.length
    },
    {
      category: 'PROMO_RULE',
      title: 'Clarín Digital descatalogado -> Baja + Alta como Clarín.com',
      detail:
        'Siempre que el suscriptor figure con Clarín Digital en sistemas, dar de baja Clarín Digital y de alta nuevamente Clarín.com.',
      frequency: audits.length
    },
    {
      category: 'PROMO_RULE',
      title: 'Insistencia >2-3 veces o mención legal -> Baja directa OK / Seguir gestión OK',
      detail:
        'Ante insistencia reiterada o mención legal/Defensa al Consumidor, tanto dar la baja directa como seguir intentando retener están OK (nunca Error Crítico).',
      frequency: audits.length
    }
  ];

  const toEntries = (
    map: Map<string, { detail: string; count: number }>,
    category: LearnedInsightEntry['category'],
    limit: number
  ): LearnedInsightEntry[] =>
    Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, limit)
      .map(([title, v]) => ({
        category,
        title,
        detail: v.detail,
        frequency: v.count
      }));

  const learnedLessons: LearnedInsightEntry[] = [
    ...trainedLessons,
    ...consolidatedCoreLessons,
    ...toEntries(criticalMap, 'CRITICAL_PATTERN', 4),
    ...toEntries(promoMap, 'PROMO_RULE', 3),
    ...toEntries(improvementMap, 'IMPROVEMENT_PATTERN', 4),
    ...toEntries(strengthMap, 'COACHING_STRENGTH', 2)
  ];

  return {
    learnedLessons,
    auditsAnalyzedCount: audits.length,
    avgHistoricalScorePct: Math.round(scoreSum / audits.length)
  };
}

export function createKnowledgeBackupSnapshot(params: {
  sourceEngine: LlmProviderId;
  glossaryText: string;
  promosText: string;
  keywordRigidity: KeywordRigidityConfig;
  notes?: string;
  includeAudits?: boolean;
}): KnowledgeBackupSnapshot {
  const stored = loadStoredAudits();
  const trainingExamples = loadTrainingExamples();
  const { learnedLessons, auditsAnalyzedCount, avgHistoricalScorePct } =
    distillLearnedInsightsFromAudits(stored, trainingExamples);

  return {
    version: '1.0',
    createdAt: new Date().toISOString(),
    sourceEngine: params.sourceEngine,
    glossaryText: params.glossaryText,
    promosText: params.promosText,
    keywordRigidity: params.keywordRigidity,
    learnedLessons,
    trainingExamples,
    auditsAnalyzedCount,
    avgHistoricalScorePct,
    notes:
      params.notes ||
      `Backup integral de aprendizaje (${auditsAnalyzedCount} auditorías estudiadas y ${trainingExamples.length} casos autoalimentados) listo para transferir a Copilot API o restaurar en Gemini.`,
    storedAudits: params.includeAudits ? stored : undefined
  };
}

export function saveKnowledgeBackupToLocal(snapshot: KnowledgeBackupSnapshot): void {
  try {
    localStorage.setItem(KNOWLEDGE_BACKUP_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.error('Error saving knowledge backup to localStorage:', err);
  }
}

export function loadKnowledgeBackupFromLocal(): KnowledgeBackupSnapshot | null {
  try {
    const raw = localStorage.getItem(KNOWLEDGE_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.glossaryText) return null;
    return parsed as KnowledgeBackupSnapshot;
  } catch {
    return null;
  }
}

export function restoreStoredAuditsFromBackup(storedAudits: unknown[]): number {
  let restored = 0;
  for (const item of storedAudits) {
    const candidate = (item as StoredAuditSummary)?.fullAudit;
    if (candidate && candidate.operadorAuditado && candidate.errorCritico) {
      saveAuditToStorage(candidate);
      restored++;
    }
  }
  return restored;
}

export function restoreTrainingExamplesFromBackup(rawExamples: unknown[]): TrainingChatExample[] {
  const incoming = rawExamples
    .map(sanitizeTrainingExample)
    .filter((x): x is TrainingChatExample => Boolean(x));
  if (incoming.length === 0) return loadTrainingExamples();
  const merged = mergeTrainingExamples(loadTrainingExamples(), incoming);
  return saveTrainingExamples(merged);
}
