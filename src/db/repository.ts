import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { resolveActiveGlossaryText, resolveActivePromosText } from '../utils/promosVersion.ts';
import {
  audits,
  autonomousRuns,
  dailyAiSpend,
  knowledgeBackups,
  monthlyChurnOverrides,
  trainingExamples,
  workspaceSettings
} from './schema.ts';
import type {
  AiUsageCostRecord,
  AutonomousConfig,
  AutonomousRunRecord,
  KeywordRigidityConfig,
  KnowledgeBackupSnapshot,
  LlmProviderId,
  TrainingChatExample
} from '../types.ts';
import type { MonthlyChurnOverride, StoredAuditSummary } from '../utils/auditStorage.ts';
import { MAX_TRAINING_EXAMPLES, sanitizeTrainingExample } from '../utils/trainingExamples.ts';

function sanitizeExternalId(raw: unknown, fallback: string): string {
  const str = String(raw || '').trim();
  return (str || fallback).slice(0, 180);
}

/** Máximo de auditorías que devuelve la lista (antes 500: las más viejas desaparecían de los tableros). */
export const AUDIT_LIST_LIMIT = 5000;
/** Cuántas de las más recientes vienen con el texto del chat; las demás se traen al abrirlas. */
export const AUDIT_LIST_WITH_TRANSCRIPT = 300;

export async function listAuditsForUser(
  userId: number,
  opts: { limit?: number; withTranscript?: number } = {}
): Promise<StoredAuditSummary[]> {
  const limit = opts.limit ?? AUDIT_LIST_LIMIT;
  const withTranscript = opts.withTranscript ?? AUDIT_LIST_WITH_TRANSCRIPT;
  try {
    const rows = await db
      .select()
      .from(audits)
      .where(eq(audits.userId, userId))
      .orderBy(desc(audits.updatedAt))
      .limit(limit);

    return rows.map((r, index) => rowToSummary(r, index >= withTranscript));
  } catch (error) {
    console.error('Failed to list audits from database:', error);
    throw new Error('No se pudieron obtener las auditorías guardadas.', { cause: error });
  }
}

/** Una auditoría completa (con el chat) por su identificador. */
export async function getAuditForUser(userId: number, externalId: string): Promise<StoredAuditSummary | null> {
  try {
    const rows = await db
      .select()
      .from(audits)
      .where(and(eq(audits.userId, userId), eq(audits.externalId, String(externalId).slice(0, 180))))
      .limit(1);
    return rows[0] ? rowToSummary(rows[0], false) : null;
  } catch (error) {
    console.error('Failed to read audit from database:', error);
    throw new Error('No se pudo obtener la auditoría.', { cause: error });
  }
}

/** Cantidad total de auditorías guardadas del usuario. */
export async function countAuditsForUser(userId: number): Promise<number> {
  const rows = await db.select({ n: sql<number>`count(*)::int` }).from(audits).where(eq(audits.userId, userId));
  return Number(rows[0]?.n) || 0;
}

function rowToSummary(r: typeof audits.$inferSelect, omitTranscript: boolean): StoredAuditSummary {
  const full = (r.fullAudit || undefined) as StoredAuditSummary['fullAudit'];
  const trim = omitTranscript && Boolean(full?.transcribedText);
  return {
      id: r.externalId,
      updatedAt: r.updatedAt.toISOString(),
      operadorAuditado: r.operadorAuditado,
      fechaConversacion: r.fechaConversacion,
      horaConversacion: r.horaConversacion,
      canalAuditado: r.canalAuditado,
      motivoAuditoria: r.motivoAuditoria,
      empresaAuditora: r.empresaAuditora,
      auditor: r.auditor,
      dniCliente: r.dniCliente,
      linkConversacion: r.linkConversacion,
      overallScore: r.overallScore,
      tuvoCritico: (r.tuvoCritico as StoredAuditSummary['tuvoCritico']) || 'No',
      figuraEnSistemas: (r.figuraEnSistemas as StoredAuditSummary['figuraEnSistemas']) || 'Sí',
      riesgoChurn: (r.riesgoChurn as StoredAuditSummary['riesgoChurn']) || 'Bajo',
      clientePerdido: Boolean(r.clientePerdido),
      errorCritico: r.errorCritico as StoredAuditSummary['errorCritico'],
      metricsSummary: (r.metricsSummary || undefined) as StoredAuditSummary['metricsSummary'],
      fullAudit: full ? { ...full, ...(trim ? { transcribedText: '' } : {}), storedId: r.externalId } : full,
      ...(trim ? { transcriptOmitted: true } : {})
  };
}

export async function upsertAuditForUser(
  userId: number,
  entry: StoredAuditSummary
): Promise<StoredAuditSummary> {
  try {
    const externalId = sanitizeExternalId(
      entry.id,
      `${entry.operadorAuditado}|${entry.fechaConversacion}|${entry.horaConversacion}|${entry.dniCliente || 'sin-dni'}`
    );
    const now = new Date();
    const values = {
      externalId,
      userId,
      operadorAuditado: String(entry.operadorAuditado || 'Bot - Sin asignar').slice(0, 120),
      fechaConversacion: String(entry.fechaConversacion || now.toISOString().split('T')[0]).slice(0, 20),
      horaConversacion: String(entry.horaConversacion || '00:00').slice(0, 20),
      canalAuditado: String(entry.canalAuditado || 'WhatsApp IN').slice(0, 80),
      motivoAuditoria: String(entry.motivoAuditoria || 'Muestra calidad').slice(0, 80),
      empresaAuditora: String(entry.empresaAuditora || 'Agea').slice(0, 80),
      auditor: String(entry.auditor || 'Calidad Agea').slice(0, 120),
      dniCliente: String(entry.dniCliente || '').slice(0, 40),
      linkConversacion: String(entry.linkConversacion || '').slice(0, 400),
      overallScore:
        typeof entry.overallScore === 'number' && Number.isFinite(entry.overallScore)
          ? Math.max(0, Math.min(1, entry.overallScore))
          : 0,
      tuvoCritico: entry.tuvoCritico === 'Sí' ? 'Sí' : 'No',
      figuraEnSistemas: entry.figuraEnSistemas === 'No' ? 'No' : 'Sí',
      riesgoChurn: String(entry.riesgoChurn || 'Bajo').slice(0, 40),
      clientePerdido: Boolean(entry.clientePerdido),
      sourceType: String(entry.fullAudit?.sourceType || 'TEXT').slice(0, 20),
      llmProviderUsed: entry.fullAudit?.llmProviderUsed
        ? String(entry.fullAudit.llmProviderUsed).slice(0, 20)
        : null,
      errorCritico: entry.errorCritico || {
        resolucion: { status: 'Correcto', observacion: '' },
        registroEnSistemas: { status: 'Correcto', observacion: '' },
        gestionRelacionada: { status: 'N/A', observacion: '' }
      },
      metricsSummary: entry.metricsSummary || null,
      fullAudit: entry.fullAudit || null,
      updatedAt: now
    };

    // Una copia sin el texto del chat (caché del navegador o lista recortada) nunca borra el chat
    // que ya está guardado: si llega vacío, se conserva el de la base.
    await db
      .insert(audits)
      .values({ ...values, createdAt: now })
      .onConflictDoUpdate({
        target: [audits.userId, audits.externalId],
        set: {
          ...values,
          fullAudit: sql`CASE
            WHEN excluded.full_audit IS NULL THEN ${audits.fullAudit}
            WHEN COALESCE(excluded.full_audit->>'transcribedText', '') = ''
              AND COALESCE(${audits.fullAudit}->>'transcribedText', '') <> ''
            THEN excluded.full_audit || jsonb_build_object('transcribedText', ${audits.fullAudit}->'transcribedText')
            ELSE excluded.full_audit
          END`
        }
      });

    return { ...entry, id: externalId, updatedAt: now.toISOString() };
  } catch (error) {
    console.error('Failed to upsert audit in database:', error);
    throw new Error('No se pudo guardar la auditoría.', { cause: error });
  }
}

export async function bulkUpsertAuditsForUser(
  userId: number,
  entries: StoredAuditSummary[]
): Promise<number> {
  // Antes: solo las primeras 250 (el resto se ignoraba sin avisar) y un error cortaba todo.
  // Ahora se intentan todas; si alguna falla se informa para que el navegador reintente.
  let savedCount = 0;
  const failed: string[] = [];
  for (const entry of entries) {
    if (!entry || !entry.operadorAuditado) continue;
    try {
      await upsertAuditForUser(userId, entry);
      savedCount++;
    } catch {
      failed.push(String(entry.id || entry.operadorAuditado));
    }
  }
  if (failed.length > 0) {
    throw new Error(`No se pudieron guardar ${failed.length} de ${savedCount + failed.length} auditorías.`);
  }
  return savedCount;
}

let learningFeedbackColumnReady: Promise<void> | null = null;

/** Agrega la columna learning_feedback si la base es anterior a este cambio (no hace falta drizzle-kit). */
function ensureLearningFeedbackColumn(): Promise<void> {
  if (!learningFeedbackColumnReady) {
    learningFeedbackColumnReady = db
      .execute(sql`ALTER TABLE training_examples ADD COLUMN IF NOT EXISTS learning_feedback jsonb`)
      .then(() => undefined)
      .catch((err) => {
        learningFeedbackColumnReady = null;
        throw err;
      });
  }
  return learningFeedbackColumnReady;
}

export async function listTrainingExamplesForUser(userId: number): Promise<TrainingChatExample[]> {
  try {
    await ensureLearningFeedbackColumn();
    const rows = await db
      .select()
      .from(trainingExamples)
      .where(eq(trainingExamples.userId, userId))
      .orderBy(desc(trainingExamples.createdAt))
      .limit(MAX_TRAINING_EXAMPLES);

    return rows
      .map((r) =>
        sanitizeTrainingExample({
          id: r.externalId,
          createdAt: r.createdAt.toISOString(),
          title: r.title,
          canalAuditado: r.canalAuditado,
          verdict: r.verdict,
          category: r.category,
          chatTranscript: r.chatTranscript,
          whatIsOk: r.whatIsOk,
          whatIsNotOk: r.whatIsNotOk,
          active: r.active,
          sourceType: r.sourceType,
          ...((r.learningFeedback as Record<string, unknown> | null) || {})
        })
      )
      .filter((x): x is TrainingChatExample => Boolean(x));
  } catch (error) {
    console.error('Failed to list training examples from database:', error);
    throw new Error('No se pudieron cargar los casos de entrenamiento.', { cause: error });
  }
}

export async function replaceTrainingExamplesForUser(
  userId: number,
  rawExamples: unknown[]
): Promise<TrainingChatExample[]> {
  try {
    const sanitized = rawExamples
      .map(sanitizeTrainingExample)
      .filter((x): x is TrainingChatExample => Boolean(x))
      .slice(0, MAX_TRAINING_EXAMPLES);

    await ensureLearningFeedbackColumn();
    await db.transaction(async (tx) => {
      await tx.delete(trainingExamples).where(eq(trainingExamples.userId, userId));
      if (sanitized.length > 0) {
        await tx.insert(trainingExamples).values(
          sanitized.map((ex) => ({
            externalId: ex.id,
            userId,
            title: ex.title,
            canalAuditado: ex.canalAuditado,
            verdict: ex.verdict,
            category: ex.category,
            chatTranscript: ex.chatTranscript,
            whatIsOk: ex.whatIsOk,
            whatIsNotOk: ex.whatIsNotOk,
            active: ex.active,
            sourceType: ex.sourceType || 'TEXT',
            learningFeedback:
              ex.aiCriteria || ex.humanCriteria || ex.corrections
                ? {
                    aiCriteria: ex.aiCriteria,
                    humanCriteria: ex.humanCriteria,
                    corrections: ex.corrections
                  }
                : null,
            createdAt: new Date(ex.createdAt || Date.now()),
            updatedAt: new Date()
          }))
        );
      }
    });

    return sanitized;
  } catch (error) {
    console.error('Failed to replace training examples in database:', error);
    throw new Error('No se pudieron guardar los casos de entrenamiento.', { cause: error });
  }
}

export interface PersistedWorkspaceSettings {
  glossaryText: string;
  promosText: string;
  keywordRigidity: KeywordRigidityConfig;
  llmProvider: LlmProviderId;
  fallbackToGemini: boolean;
  injectLearnedBackup: boolean;
  maxDailyBudgetUsd: number;
  autonomousConfig?: AutonomousConfig | null;
}

export async function getWorkspaceSettingsForUser(
  userId: number
): Promise<PersistedWorkspaceSettings | null> {
  try {
    const rows = await db
      .select()
      .from(workspaceSettings)
      .where(eq(workspaceSettings.userId, userId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      glossaryText: resolveActiveGlossaryText(row.glossaryText).text,
      // Una copia sin editar de una base oficial anterior se sirve ya actualizada.
      promosText: resolveActivePromosText(row.promosText).text,
      keywordRigidity: row.keywordRigidity as KeywordRigidityConfig,
      llmProvider: row.llmProvider === 'copilot' ? 'copilot' : 'gemini',
      fallbackToGemini: Boolean(row.fallbackToGemini),
      injectLearnedBackup: Boolean(row.injectLearnedBackup),
      maxDailyBudgetUsd: Number(row.maxDailyBudgetUsd) || 5,
      autonomousConfig: (row.autonomousConfig || null) as AutonomousConfig | null
    };
  } catch (error) {
    console.error('Failed to read workspace settings from database:', error);
    throw new Error('No se pudo cargar la configuración del espacio de trabajo.', { cause: error });
  }
}

export async function upsertWorkspaceSettingsForUser(
  userId: number,
  input: PersistedWorkspaceSettings
): Promise<PersistedWorkspaceSettings> {
  try {
    const now = new Date();
    const values = {
      userId,
      glossaryText: String(input.glossaryText || ''),
      promosText: String(input.promosText || ''),
      keywordRigidity: input.keywordRigidity,
      llmProvider: input.llmProvider === 'copilot' ? 'copilot' : 'gemini',
      fallbackToGemini: Boolean(input.fallbackToGemini),
      injectLearnedBackup: Boolean(input.injectLearnedBackup),
      maxDailyBudgetUsd: Math.max(0.05, Math.min(5000, Number(input.maxDailyBudgetUsd) || 5)),
      autonomousConfig: input.autonomousConfig || null,
      updatedAt: now
    };

    await db
      .insert(workspaceSettings)
      .values(values)
      .onConflictDoUpdate({
        target: workspaceSettings.userId,
        set: values
      });

    return {
      ...input,
      llmProvider: values.llmProvider === 'copilot' ? 'copilot' : 'gemini',
      maxDailyBudgetUsd: values.maxDailyBudgetUsd
    };
  } catch (error) {
    console.error('Failed to upsert workspace settings in database:', error);
    throw new Error('No se pudo guardar la configuración.', { cause: error });
  }
}

export async function getLatestKnowledgeBackupForUser(
  userId: number
): Promise<KnowledgeBackupSnapshot | null> {
  try {
    const rows = await db
      .select()
      .from(knowledgeBackups)
      .where(eq(knowledgeBackups.userId, userId))
      .orderBy(desc(knowledgeBackups.createdAt))
      .limit(1);

    const row = rows[0];
    return row ? (row.snapshot as KnowledgeBackupSnapshot) : null;
  } catch (error) {
    console.error('Failed to read knowledge backup from database:', error);
    throw new Error('No se pudo cargar el respaldo de conocimiento.', { cause: error });
  }
}

export async function createKnowledgeBackupForUser(
  userId: number,
  snapshot: KnowledgeBackupSnapshot
): Promise<KnowledgeBackupSnapshot> {
  try {
    await db.insert(knowledgeBackups).values({
      userId,
      version: String(snapshot.version || '1.0').slice(0, 20),
      sourceEngine: snapshot.sourceEngine === 'copilot' ? 'copilot' : 'gemini',
      auditsAnalyzedCount: Number(snapshot.auditsAnalyzedCount) || 0,
      avgHistoricalScorePct: Number(snapshot.avgHistoricalScorePct) || 0,
      snapshot
    });
    return snapshot;
  } catch (error) {
    console.error('Failed to save knowledge backup in database:', error);
    throw new Error('No se pudo guardar el respaldo de conocimiento.', { cause: error });
  }
}

export async function getMonthlyChurnOverridesForUser(
  userId: number
): Promise<Record<string, MonthlyChurnOverride>> {
  try {
    const rows = await db
      .select()
      .from(monthlyChurnOverrides)
      .where(eq(monthlyChurnOverrides.userId, userId));

    const out: Record<string, MonthlyChurnOverride> = {};
    for (const r of rows) {
      out[r.monthKey] = {
        clientesEnElMes: r.clientesEnElMes,
        clientesPerdidosMes: r.clientesPerdidosMes
      };
    }
    return out;
  } catch (error) {
    console.error('Failed to load monthly churn overrides:', error);
    throw new Error('No se pudieron cargar los parámetros de churn.', { cause: error });
  }
}

export async function upsertMonthlyChurnOverrideForUser(
  userId: number,
  monthKey: string,
  clientesEnElMes: number,
  clientesPerdidosMes: number
): Promise<void> {
  try {
    const now = new Date();
    const safeMonth = String(monthKey).slice(0, 7);
    const safeTotal = Math.max(0, Math.round(Number(clientesEnElMes) || 0));
    const safeLost = Math.max(0, Math.round(Number(clientesPerdidosMes) || 0));

    await db
      .insert(monthlyChurnOverrides)
      .values({
        userId,
        monthKey: safeMonth,
        clientesEnElMes: safeTotal,
        clientesPerdidosMes: safeLost,
        updatedAt: now
      })
      .onConflictDoUpdate({
        target: [monthlyChurnOverrides.userId, monthlyChurnOverrides.monthKey],
        set: {
          clientesEnElMes: safeTotal,
          clientesPerdidosMes: safeLost,
          updatedAt: now
        }
      });
  } catch (error) {
    console.error('Failed to upsert monthly churn override:', error);
    throw new Error('No se pudo guardar el parámetro mensual de churn.', { cause: error });
  }
}

export async function recordAutonomousRunForUser(
  userId: number,
  record: AutonomousRunRecord
): Promise<void> {
  try {
    await db.insert(autonomousRuns).values({
      runId: String(record.runId).slice(0, 60),
      userId,
      trigger: record.trigger === 'scheduled' ? 'scheduled' : 'manual',
      providerUsed: record.providerUsed === 'copilot' ? 'copilot' : 'gemini',
      totalDailyPool: Number(record.totalDailyPool) || 0,
      calculatedDailyQuota: Number(record.calculatedDailyQuota) || 0,
      sampledCount: Number(record.sampledCount) || 0,
      auditedCount: Number(record.auditedCount) || 0,
      failedCount: Number(record.failedCount) || 0,
      sourceNote: String(record.sourceNote || '').slice(0, 400),
      items: record.items || []
    });
  } catch (error) {
    console.error('Failed to record autonomous run in database:', error);
    throw new Error('No se pudo guardar el historial de ejecución autónoma.', { cause: error });
  }
}

export async function listAutonomousRunsForUser(userId: number): Promise<AutonomousRunRecord[]> {
  try {
    const rows = await db
      .select()
      .from(autonomousRuns)
      .where(eq(autonomousRuns.userId, userId))
      .orderBy(desc(autonomousRuns.createdAt))
      .limit(20);

    return rows.map((r) => ({
      runId: r.runId,
      startedAt: r.createdAt.toISOString(),
      finishedAt: r.createdAt.toISOString(),
      trigger: r.trigger === 'scheduled' ? 'scheduled' : 'manual',
      providerUsed: r.providerUsed === 'copilot' ? 'copilot' : 'gemini',
      totalDailyPool: r.totalDailyPool,
      calculatedDailyQuota: r.calculatedDailyQuota,
      sampledCount: r.sampledCount,
      auditedCount: r.auditedCount,
      failedCount: r.failedCount,
      sourceNote: r.sourceNote,
      items: (Array.isArray(r.items) ? r.items : []) as AutonomousRunRecord['items']
    }));
  } catch (error) {
    console.error('Failed to list autonomous runs from database:', error);
    throw new Error('No se pudo consultar el historial de ejecuciones autónomas.', { cause: error });
  }
}

export async function getDailyAiSpendForUser(userId: number, dateKey: string) {
  try {
    const rows = await db
      .select()
      .from(dailyAiSpend)
      .where(and(eq(dailyAiSpend.userId, userId), eq(dailyAiSpend.dateKey, dateKey)))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Failed to load daily AI spend:', error);
    throw new Error('No se pudo consultar el consumo diario.', { cause: error });
  }
}

export async function addDailyAiSpendForUser(
  userId: number,
  dateKey: string,
  usage: AiUsageCostRecord
) {
  try {
    const existing = await getDailyAiSpendForUser(userId, dateKey);
    const nextSpent = Number(
      ((existing?.spentUsd || 0) + Math.max(0, usage.estimatedCostUsd || 0)).toFixed(6)
    );
    const nextCount = (existing?.auditsCount || 0) + 1;
    const nextIn = (existing?.inputTokens || 0) + Math.max(0, usage.inputTokens || 0);
    const nextOut = (existing?.outputTokens || 0) + Math.max(0, usage.outputTokens || 0);
    const now = new Date();

    await db
      .insert(dailyAiSpend)
      .values({
        userId,
        dateKey,
        spentUsd: nextSpent,
        auditsCount: nextCount,
        inputTokens: nextIn,
        outputTokens: nextOut,
        updatedAt: now
      })
      .onConflictDoUpdate({
        target: [dailyAiSpend.userId, dailyAiSpend.dateKey],
        set: {
          spentUsd: nextSpent,
          auditsCount: nextCount,
          inputTokens: nextIn,
          outputTokens: nextOut,
          updatedAt: now
        }
      });

    return {
      dateKey,
      spentUsd: nextSpent,
      auditsCount: nextCount,
      inputTokens: nextIn,
      outputTokens: nextOut
    };
  } catch (error) {
    console.error('Failed to update daily AI spend:', error);
    throw new Error('No se pudo registrar el consumo diario.', { cause: error });
  }
}
