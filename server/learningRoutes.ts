// ============================================================================
// API de aprendizaje supervisado (/api/learning/*).
// Los permisos por ruta están en src/middleware/routePermissions.ts y se
// controlan ANTES de llegar acá (requireUser + enforceRoutePermissions).
// ============================================================================
import type express from 'express';
import { randomUUID } from 'node:crypto';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  LearningError,
  createCaseFromReview,
  createSuggestions,
  decideEntry,
  diffSnapshots,
  claimImportsForProcessing,
  deleteImport,
  finishImport,
  getAiAuditOutput,
  importSummary,
  listImports,
  resetStuckImports,
  saveImportRows,
  getCase,
  getEntry,
  listCases,
  listEntries,
  listEvalRuns,
  listVersions,
  revertEntry,
  saveAiAuditOutput,
  saveEvalRun,
  setCaseSplit,
  updateEntry,
  type DecisionAction,
  type EvalRunRecord,
  listHumanReferenceRows
} from '../src/db/learningStore.ts';
import { computeLearningStats, detectRecurringPatterns, filterCases, filterEntries, type LearningStatsFilters } from '../src/learning/stats.ts';
import { computeEvalMetrics, computeReviewFlagMetrics, type EvalCaseInput } from '../src/learning/evalMetrics.ts';
import { extractCriteriaObservations, extractCriteriaStatuses } from '../src/utils/learningFeedback.ts';
import type { LearningStatus } from '../src/learning/types.ts';
import { computeCalibration, type CalibrationReport } from '../src/learning/calibration.ts';
import { MAX_SHEET_BYTES, parseCalidadSheet, readSheet } from '../src/learning/sheetImport.ts';
import { computeHumanProfile, humanPriorEnabled, humanProfileMinAudits, type HumanProfile } from '../src/learning/humanProfile.ts';

// ---------------------------------------------------------------------------
// Calibración por criterio contra Calidad (src/learning/calibration.ts).
// Se recalcula como mucho cada 5 minutos o cuando entra un caso nuevo.
// LEARNING_CALIBRATION=false la apaga.
// ---------------------------------------------------------------------------
let calibrationCache: { at: number; report: CalibrationReport } | null = null;
export const calibrationEnabled = () => String(process.env.LEARNING_CALIBRATION ?? 'true').toLowerCase() !== 'false';
export const invalidateCalibration = () => {
  calibrationCache = null;
  humanProfileCache = null;
};
export async function getCalibration(force = false): Promise<CalibrationReport> {
  if (!force && calibrationCache && Date.now() - calibrationCache.at < 5 * 60_000) return calibrationCache.report;
  const report = computeCalibration(await listCases(), {
    minCompared: Number(process.env.LEARNING_CALIBRATION_MIN_CASES) || 8
  });
  calibrationCache = { at: Date.now(), report };
  return report;
}

// Perfil de cómo audita Calidad (src/learning/humanProfile.ts): sale solo de las
// decisiones humanas, así que sirve apenas se sube una planilla, aunque las filas
// todavía no se hayan procesado con la IA. LEARNING_HUMAN_PROFILE=false lo apaga.
let humanProfileCache: { at: number; profile: HumanProfile } | null = null;
export const humanProfileEnabled = () => String(process.env.LEARNING_HUMAN_PROFILE ?? 'true').toLowerCase() !== 'false';
export async function getHumanProfile(force = false): Promise<HumanProfile> {
  if (!force && humanProfileCache && Date.now() - humanProfileCache.at < 5 * 60_000) return humanProfileCache.profile;
  const profile = computeHumanProfile(await listHumanReferenceRows());
  humanProfileCache = { at: Date.now(), profile };
  return profile;
}

export interface LearningRouteDeps {
  /** Corre una auditoría con la IA (executeAuditPipeline). */
  runAudit: (
    body: Record<string, unknown>,
    opts: { learningMode: 'full' | 'none'; actorEmail: string }
  ) => Promise<any>;
  /** true si hay un proveedor de IA configurado (GEMINI_API_KEY o Copilot). */
  aiAvailable: () => boolean;
  /** true si Botmaker está configurado (para traer el chat desde el link). */
  botmakerAvailable?: () => boolean;
}

const actorOf = (req: AuthRequest) => String(req.user?.email || req.user?.uid || 'desconocido').toLowerCase();

const STATUSES: LearningStatus[] = ['pendiente', 'aprobado', 'rechazado', 'observacion', 'desactivado'];

function readFilters(q: any): LearningStatsFilters {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const estado = s(q.estado);
  return {
    canal: s(q.canal),
    formulario: s(q.formulario),
    criterio: s(q.criterio),
    auditor: s(q.auditor)?.toLowerCase(),
    estado: estado && (STATUSES as string[]).includes(estado) ? (estado as LearningStatus) : undefined,
    from: date(q.from),
    to: date(q.to)
  };
}

function sendError(res: express.Response, err: any) {
  if (err instanceof LearningError) return res.status(err.status).json({ error: err.message });
  console.error('Error en aprendizaje:', err?.message || err);
  return res.status(503).json({ error: 'No se pudo acceder a la base de aprendizajes. Revisá la conexión a Postgres.' });
}

/** Guarda la salida de la IA para poder comparar después con la corrección humana. */
export async function recordAuditForLearning(
  auditResponse: any,
  ctx: { rawModelCriteria: Record<string, string>; transcript: string; canal: string; learningUsedIds: string[]; actor: string; similarities?: Record<string, number> }
): Promise<void> {
  const auditRef = randomUUID();
  try {
    await saveAiAuditOutput({
      auditRef,
      chatTranscript: String(ctx.transcript || ''),
      canal: ctx.canal,
      formulario: 'BOT - Solicitud de baja',
      criteria: extractCriteriaStatuses(auditResponse),
      rawCriteria: ctx.rawModelCriteria,
      observaciones: extractCriteriaObservations(auditResponse),
      score: typeof auditResponse.overallScore === 'number' ? auditResponse.overallScore : null,
      pec: auditResponse.tuvoCritico === 'Sí',
      dictamen: auditResponse.qaReport?.dictamenFinal || null,
      learningUsed: ctx.learningUsedIds,
      createdBy: ctx.actor
    });
    auditResponse.auditRef = auditRef;
  } catch (err: any) {
    // Sin Postgres la auditoría sigue funcionando, pero no se puede enviar a aprendizaje.
    console.warn('No se guardó la salida de la IA para aprendizaje:', err?.message || err);
  }
}

export function registerLearningRoutes(app: express.Express, deps: LearningRouteDeps) {
  app.get('/api/learning/entries', async (req, res) => {
    try {
      const filters = readFilters(req.query);
      const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 300));
      const entries = filterEntries(await listEntries(), filters).slice(0, limit);
      return res.json({ entries });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/entries/:id', async (req, res) => {
    try {
      const entry = await getEntry(req.params.id);
      if (!entry) return res.status(404).json({ error: 'Aprendizaje no encontrado.' });
      const [versions, learningCase] = await Promise.all([
        listVersions(entry.id),
        entry.caseId ? getCase(entry.caseId) : Promise.resolve(null)
      ]);
      return res.json({ entry, versions, case: learningCase });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/entries/:id/versions', async (req, res) => {
    try {
      return res.json({ versions: await listVersions(req.params.id) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/entries/:id/compare', async (req, res) => {
    try {
      const versions = await listVersions(req.params.id);
      const a = versions.filter((v) => v.version === Number(req.query.a)).pop();
      const b = versions.filter((v) => v.version === Number(req.query.b)).pop();
      if (!a || !b) return res.status(404).json({ error: 'Versión no encontrada.' });
      return res.json({ a, b, cambios: diffSnapshots(a.snapshot, b.snapshot) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.patch('/api/learning/entries/:id', async (req: AuthRequest, res) => {
    try {
      const b = req.body || {};
      const entry = await updateEntry(
        req.params.id,
        {
          auditorStatus: typeof b.auditorStatus === 'string' ? b.auditorStatus : undefined,
          justificacion: typeof b.justificacion === 'string' ? b.justificacion : undefined,
          evidencia: typeof b.evidencia === 'string' ? b.evidencia : undefined,
          reglaGlosario: typeof b.reglaGlosario === 'string' ? b.reglaGlosario : undefined,
          excepcionAutorizada: typeof b.excepcionAutorizada === 'boolean' ? b.excepcionAutorizada : undefined
        },
        actorOf(req)
      );
      return res.json({ entry });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/entries/:id/decision', async (req: AuthRequest, res) => {
    try {
      const accion = String(req.body?.accion || '') as DecisionAction;
      const nota = typeof req.body?.nota === 'string' ? req.body.nota : undefined;
      return res.json({ entry: await decideEntry(req.params.id, accion, actorOf(req), nota) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/entries/:id/revert', async (req: AuthRequest, res) => {
    try {
      const version = Number(req.body?.version);
      if (!Number.isInteger(version) || version < 1) return res.status(400).json({ error: 'Versión no válida.' });
      return res.json({ entry: await revertEntry(req.params.id, version, actorOf(req)) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/cases', async (req: AuthRequest, res) => {
    try {
      const b = req.body || {};
      if (typeof b.auditRef !== 'string' || !b.auditRef.trim()) {
        return res.status(400).json({ error: 'Falta la referencia de la auditoría (auditRef).' });
      }
      const result = await createCaseFromReview({
        auditRef: b.auditRef.trim().slice(0, 80),
        reviews: b.reviews,
        referenceScore: typeof b.referenceScore === 'number' ? b.referenceScore : null,
        referencePec: typeof b.referencePec === 'boolean' ? b.referencePec : null,
        referenceDictamen: typeof b.referenceDictamen === 'string' ? b.referenceDictamen : null,
        formulario: typeof b.formulario === 'string' ? b.formulario : undefined,
        actor: actorOf(req)
      });
      invalidateCalibration();
      return res.status(201).json(result);
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/cases', async (req, res) => {
    try {
      const cases = filterCases(await listCases(), readFilters(req.query)).map(({ chatTranscript, ...rest }) => ({
        ...rest,
        chatChars: chatTranscript.length
      }));
      return res.json({ cases });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.patch('/api/learning/cases/:id/split', async (req: AuthRequest, res) => {
    try {
      const updated = await setCaseSplit(req.params.id, req.body?.split);
      invalidateCalibration();
      return res.json({ case: updated });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/stats', async (req, res) => {
    try {
      const minCount = Math.max(2, Math.min(20, Number(req.query.minCount) || 3));
      const [cases, entries] = await Promise.all([listCases(), listEntries()]);
      return res.json({ stats: computeLearningStats(cases, entries, readFilters(req.query), minCount) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  // =========================================================================
  // IMPORTAR AUDITORÍAS DE CALIDAD DESDE PLANILLA (Excel .xlsx o .csv)
  // 1) POST /imports: lee y valida la planilla y guarda las filas como "pendientes".
  // 2) POST /imports/process: por cada fila trae el chat (columna de texto o Botmaker
  //    por el link), lo audita la IA y crea el caso comparando con Calidad. Las
  //    correcciones quedan pendientes de aprobación como cualquier otra.
  // =========================================================================
  void resetStuckImports().catch(() => null);
  const importJob = { running: false, startedAt: '', done: 0, total: 0, by: '' };

  app.post('/api/learning/imports', async (req: AuthRequest, res) => {
    try {
      const fileName = String(req.body?.fileName || 'planilla').slice(0, 200);
      const b64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
      if (!b64) return res.status(400).json({ error: 'No llegó el archivo.' });
      const data = new Uint8Array(Buffer.from(b64, 'base64'));
      if (data.byteLength === 0) return res.status(400).json({ error: 'El archivo está vacío.' });
      if (data.byteLength > MAX_SHEET_BYTES) return res.status(413).json({ error: 'El archivo supera los 15 MB.' });
      let parsed;
      try {
        parsed = parseCalidadSheet(readSheet(fileName, data));
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'No se pudo leer la planilla.' });
      }
      const batchId = randomUUID();
      const saved = await saveImportRows(
        batchId,
        fileName,
        parsed.rows.map((r) => ({
          rowNumber: r.rowNumber,
          link: r.meta.link || null,
          transcript: r.transcript,
          meta: r.meta as unknown as Record<string, string>,
          referenceCriteria: r.criteria,
          referenceObservaciones: r.observaciones,
          referencePec: r.referencePec,
          warnings: r.warnings
        })),
        actorOf(req)
      );
      invalidateCalibration();
      return res.status(201).json({
        batchId,
        fileName,
        totalDataRows: parsed.totalDataRows,
        imported: saved.inserted,
        alreadyImported: saved.duplicates,
        rejected: parsed.rejected,
        rowsWithWarnings: parsed.rows
          .filter((r) => r.warnings.length > 0)
          .slice(0, 100)
          .map((r) => ({ rowNumber: r.rowNumber, warnings: r.warnings })),
        unmappedColumns: parsed.unmappedColumns,
        missingCriteria: parsed.missingCriteria,
        withTranscript: parsed.rows.filter((r) => r.transcript).length,
        botmakerConfigured: deps.botmakerAvailable ? deps.botmakerAvailable() : false,
        aiConfigured: deps.aiAvailable()
      });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/imports', async (req, res) => {
    try {
      const estado = typeof req.query.estado === 'string' ? req.query.estado : undefined;
      // Copia del estado ANTES de leer la base: si dice "terminado", los conteos ya son finales.
      const job = { ...importJob };
      const [summary, rows] = await Promise.all([importSummary(), listImports({ estado, limit: Number(req.query.limit) || 300 })]);
      return res.json({
        summary,
        job,
        botmakerConfigured: deps.botmakerAvailable ? deps.botmakerAvailable() : false,
        aiConfigured: deps.aiAvailable(),
        // DNI enmascarado: la lista es para seguimiento, no para ver datos del cliente.
        rows: rows.map((r) => ({ ...r, meta: { ...r.meta, dni: r.meta.dni ? `***${String(r.meta.dni).slice(-3)}` : '' } }))
      });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.delete('/api/learning/imports/:id', async (req, res) => {
    try {
      const ok = await deleteImport(req.params.id);
      if (ok) invalidateCalibration();
      return ok ? res.json({ ok: true }) : res.status(404).json({ error: 'No se encontró la fila o ya fue procesada.' });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/imports/process', async (req: AuthRequest, res) => {
    try {
      if (importJob.running) {
        return res.status(409).json({ error: `Ya se están procesando filas (${importJob.done} de ${importJob.total}).`, job: importJob });
      }
      if (!deps.aiAvailable()) {
        return res.status(400).json({
          error: 'No hay proveedor de IA configurado (GEMINI_API_KEY). Las filas quedan pendientes y se procesan cuando esté configurado.'
        });
      }
      const max = Math.max(1, Math.min(100, Number(req.body?.max) || 20));
      const claimed = await claimImportsForProcessing(max, Boolean(req.body?.reintentar));
      if (claimed.length === 0) return res.json({ job: importJob, message: 'No hay filas pendientes.' });
      const actor = actorOf(req);
      Object.assign(importJob, { running: true, startedAt: new Date().toISOString(), done: 0, total: claimed.length, by: actor });
      res.status(202).json({ job: importJob });

      void (async () => {
        const botmaker = deps.botmakerAvailable ? deps.botmakerAvailable() : false;
        for (const row of claimed) {
          try {
            if (!row.transcript && !botmaker) {
              await finishImport(row.id, {
                estado: 'sin_chat',
                error: 'Sin texto del chat: configurá Botmaker (BOTMAKER_ACCESS_TOKEN) o agregá a la planilla una columna "Chat" con la conversación.'
              });
              continue;
            }
            const m = row.meta || {};
            const audit = await deps.runAudit(
              {
                ...(row.transcript ? { chatTranscript: row.transcript } : { autoFetchIntegrations: true }),
                metadata: {
                  canalAuditado: m.canal,
                  operadorAuditado: m.operador,
                  fechaConversacion: m.fecha,
                  horaConversacion: m.hora,
                  linkConversacion: row.link || '',
                  motivoAuditoria: m.motivo,
                  empresaAuditora: m.empresa,
                  auditor: m.auditor,
                  dniCliente: m.dni
                }
              },
              { learningMode: 'full', actorEmail: `planilla (${actor})` }
            );
            if (!audit?.auditRef) throw new Error('La auditoría de la IA no quedó guardada para aprendizaje (¿Postgres?).');
            const reviews: Record<string, any> = {};
            for (const [key, status] of Object.entries(row.referenceCriteria)) {
              const obs = row.referenceObservaciones[key] || '';
              reviews[key] = {
                status,
                observacion: obs,
                justificacion: obs || 'Resultado de la auditoría de Calidad importada desde planilla (sin observación).'
              };
            }
            const created = await createCaseFromReview({
              auditRef: audit.auditRef,
              reviews,
              referencePec: row.referencePec,
              referenceDictamen: row.referencePec ? 'Reprobado (PEC)' : null,
              formulario: 'Planilla de Calidad',
              actor: `planilla (${row.createdBy})`
            });
            await finishImport(row.id, { estado: 'procesado', auditRef: audit.auditRef, caseId: created.case.id });
          } catch (err: any) {
            const msg = String(err?.message || err || 'Error');
            const noChat = /requiere el texto|botmaker|vac[ií]o|transcript/i.test(msg);
            await finishImport(row.id, { estado: noChat ? 'sin_chat' : 'error', error: msg }).catch(() => null);
          } finally {
            importJob.done++;
          }
        }
        importJob.running = false;
        invalidateCalibration();
      })();
    } catch (err) {
      importJob.running = false;
      return sendError(res, err);
    }
  });

  // Calibración: en qué criterios la IA se aparta del criterio de Calidad y hacia dónde.
  app.get('/api/learning/calibration', async (_req, res) => {
    try {
      return res.json({ enabled: calibrationEnabled(), calibration: await getCalibration(true) });
    } catch (err) {
      return sendError(res, err);
    }
  });

  // Perfil de Calidad: cómo decide Calidad (tasa de error y motivos por criterio).
  app.get('/api/learning/human-profile', async (_req, res) => {
    try {
      return res.json({
        enabled: humanProfileEnabled(),
        priorAdjust: humanPriorEnabled(),
        minAudits: humanProfileMinAudits(),
        profile: await getHumanProfile(true)
      });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/suggestions/generate', async (req: AuthRequest, res) => {
    try {
      const minCount = Math.max(2, Math.min(20, Number(req.body?.minCount) || 3));
      const patterns = detectRecurringPatterns(await listEntries(), minCount);
      const created = await createSuggestions(patterns, `sistema (pedido por ${actorOf(req)})`);
      return res.json({ created, patterns: patterns.length });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/usage/:auditRef', async (req, res) => {
    try {
      const out = await getAiAuditOutput(req.params.auditRef);
      if (!out) return res.status(404).json({ error: 'Auditoría no encontrada.' });
      const entries = await Promise.all(out.learningUsed.map((id) => getEntry(id)));
      return res.json({
        auditRef: out.auditRef,
        createdAt: out.createdAt,
        createdBy: out.createdBy,
        entries: entries.filter(Boolean)
      });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.get('/api/learning/eval/runs', async (_req, res) => {
    try {
      return res.json({ runs: await listEvalRuns() });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/learning/eval/run', async (req: AuthRequest, res) => {
    try {
      const maxCases = Math.max(1, Math.min(20, Number(req.body?.maxCases) || 10));
      const run: EvalRunRecord = {
        id: randomUUID(),
        status: 'corriendo',
        createdBy: actorOf(req),
        createdAt: new Date().toISOString(),
        finishedAt: null,
        config: { maxCases },
        metrics: null,
        perCase: null,
        error: null
      };
      const testCases = (await listCases()).filter((c) => c.split === 'prueba').slice(0, maxCases);
      if (testCases.length === 0) {
        return res.status(400).json({
          error: 'No hay casos en el grupo de prueba. Se asignan solos (≈20 % de los casos enviados) o se pueden mover desde la lista de casos.'
        });
      }
      if (!deps.aiAvailable()) {
        run.status = 'pendiente_sin_ia';
        run.finishedAt = new Date().toISOString();
        run.error = 'No hay proveedor de IA configurado (GEMINI_API_KEY): la prueba quedó pendiente. No se generaron resultados.';
        await saveEvalRun(run);
        return res.json({ run });
      }
      run.config = { maxCases, caseIds: testCases.map((c) => c.id) };
      await saveEvalRun(run);
      res.status(202).json({ run });

      void (async () => {
        const baseline: EvalCaseInput[] = [];
        const withLearning: EvalCaseInput[] = [];
        const flagItems: { flaggedKeys: string[]; predicted: Record<string, string>; reference: Record<string, string> }[] = [];
        const perCase: any[] = [];
        for (const c of testCases) {
          const reference = {
            criteria: c.referenceCriteria,
            score: c.referenceScore,
            pec: c.referencePec,
            dictamen: c.referenceDictamen
          };
          const body = { chatTranscript: c.chatTranscript, metadata: { canalAuditado: c.canal } };
          const row: any = { caseId: c.id, canal: c.canal };
          try {
            const a = await deps.runAudit(body, { learningMode: 'none', actorEmail: 'banco-de-pruebas' });
            const b = await deps.runAudit(body, { learningMode: 'full', actorEmail: 'banco-de-pruebas' });
            const toPred = (x: any) => ({
              criteria: extractCriteriaStatuses(x),
              score: typeof x.overallScore === 'number' ? x.overallScore : null,
              pec: x.tuvoCritico === 'Sí',
              dictamen: x.qaReport?.dictamenFinal || null
            });
            baseline.push({ caseId: c.id, reference, predicted: toPred(a) });
            withLearning.push({ caseId: c.id, reference, predicted: toPred(b) });
            row.original = computeEvalMetrics([baseline[baseline.length - 1]]);
            row.conAprendizaje = computeEvalMetrics([withLearning[withLearning.length - 1]]);
            row.aprendizajesUsados = Array.isArray(b.learningUsed) ? b.learningUsed.length : 0;
            const flaggedKeys: string[] = Array.from(
              new Set<string>((b.revisionHumana?.motivos || []).map((m: any) => String(m.criterio)))
            );
            row.criteriosParaRevisar = flaggedKeys;
            flagItems.push({ flaggedKeys, predicted: extractCriteriaStatuses(b), reference: c.referenceCriteria });
          } catch (err: any) {
            row.error = err?.message || 'Error al auditar';
          }
          perCase.push(row);
        }
        run.finishedAt = new Date().toISOString();
        run.perCase = perCase;
        if (baseline.length === 0) {
          run.status = 'fallido';
          run.error = 'Ningún caso pudo auditarse con la IA. Ver errores por caso.';
        } else {
          run.status = 'completado';
          run.metrics = {
            original: computeEvalMetrics(baseline),
            conAprendizaje: computeEvalMetrics(withLearning),
            // Utilidad de las alertas de revisión humana (sobre la corrida con aprendizajes).
            revisionHumana: computeReviewFlagMetrics(flagItems)
          } as any;
        }
        await saveEvalRun(run).catch((e) => console.error('No se guardó la corrida de evaluación:', e));
      })();
    } catch (err) {
      return sendError(res, err);
    }
  });
}
