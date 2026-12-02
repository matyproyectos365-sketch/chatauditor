import express from "express";
import path from "path";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createServer as createViteServer } from "vite";
import { generateContentWithRetry } from "./server/gemini.ts";
import {
  getIntegrationsStatus,
  fetchAllExternalContext,
  fetchDailyBotmakerCandidates,
  normalizeCanalAuditado,
  ExternalSystemsContext,
  DailyCandidateSession
} from "./server/integrations.ts";
import {
  estimateLlmCostUsd,
  generateAuditJsonWithProvider,
  getLlmProvidersStatus
} from "./server/llmProvider.ts";
import {
  DEFAULT_AUTONOMOUS_CONFIG,
  sanitizeAutonomousConfig,
  calculateDailySampleQuota,
  selectRandomSample
} from "./server/autonomous.ts";
import {
  formatNormalizedTranscript,
  detectOperatorFromTranscript,
  detectChannelFromTranscript,
  extractEmailTextFromEml,
  isRawEmlContent
} from "./src/utils/chatParser.ts";
import {
  OFFICIAL_GLOSSARY_BOT,
  OFFICIAL_RETENTION_PROMOS
} from "./src/constants/officialKnowledgeBase.ts";
import {
  applyQualityFlexibilityAndScoring,
  getAiSensitivityProfile,
  sanitizeKeywordRigidityConfig
} from "./src/utils/rigidityScoring.ts";
import type {
  AiUsageCostRecord,
  AutonomousBatchItem,
  AutonomousBatchProgress,
  AutonomousConfig,
  AutonomousRunRecord,
  DailyBudgetStatus,
  KnowledgeBackupSnapshot,
  LearnedInsightEntry,
  LlmProviderId,
  TrainingChatExample
} from "./src/types.ts";
import {
  sanitizeTrainingExample,
  mergeTrainingExamples
} from "./src/utils/trainingExamples.ts";
import { requireAuth, AuthRequest } from "./src/middleware/auth.ts";
import {
  listAuditsForUser,
  upsertAuditForUser,
  bulkUpsertAuditsForUser,
  listTrainingExamplesForUser,
  replaceTrainingExamplesForUser,
  getWorkspaceSettingsForUser,
  upsertWorkspaceSettingsForUser,
  getLatestKnowledgeBackupForUser,
  createKnowledgeBackupForUser,
  getMonthlyChurnOverridesForUser,
  upsertMonthlyChurnOverrideForUser,
  recordAutonomousRunForUser,
  listAutonomousRunsForUser,
  getDailyAiSpendForUser,
  addDailyAiSpendForUser,
  PersistedWorkspaceSettings
} from "./src/db/repository.ts";
import type { StoredAuditSummary } from "./src/utils/auditStorage.ts";
import { Type, ThinkingLevel } from "@google/genai";

const OPERADORES_LIST = [
  "Bot - Centofanti Matias",
  "Bot - Alvarez Velasco Francesca Pamela",
  "Bot - Raso Melisa",
  "Bot - Da Silva Nicole Guadalupe",
  "Bot -  Galvan Katherine Jeanette",
  "Bot - Montivero Ariana",
  "Bot - Olivera Brenda Aldana",
  "Bot - Reta Gisela",
  "Bot- Pino Barbara",
  "Bot - Sosa Milagros Belen",
  "Bot - Van Dick Erik German",
  "Bot - Fidalgo Yamila Ayelen",
  "Bot - Muñoz Yamila Paula",
  "Bot - Galeano Macarena Ailen",
  "Bot - Gutierrez Magda Elena",
  "Bot - Medina Andrea Yohana",
  "Bot - Martinez Gabriela Alejandra",
  "Bot - Rizzi Facundo",
  "Bot - Poblete Argañaraz Ariel Eduardo",
  "Bot - Guzmán Diego Agustín",
  "Bot - Echavarria Milagro",
  "Bot - Felices Camila",
  "Bot - Muñoz Sabina",
  "Bot - Romano Julian",
  "Bot - Avalos Carolina",
  "Bot- Mansilla Pablo",
  "Bot - Godoy Nicce Joaquin",
  "Bot- Calleja Eugenia Dolores",
  "Bot - Chaparro Nicolas"
];

const CANALES_LIST = [
  "WhatsApp IN",
  "WhatsApp OUT",
  "WhatsApp WAme",
  "Webchat",
  "Mail",
  "Facebook y FB Messenger",
  "Instagram",
  "Twitter y Tweets"
];

const criticalCriterionSchema = {
  type: Type.OBJECT,
  properties: {
    status: { type: Type.STRING },
    observacion: { type: Type.STRING },
    severity: { type: Type.STRING, enum: ["OK", "FALLO"] }
  },
  required: ["status", "observacion"]
};

const qualityCriterionSchema = {
  type: Type.OBJECT,
  properties: {
    status: { type: Type.STRING },
    observacion: { type: Type.STRING },
    severity: { type: Type.STRING, enum: ["OK", "ADVERTENCIA", "FALLO"] }
  },
  required: ["status", "observacion"]
};


async function startServer() {
  try {
    const app = express();
    const PORT = 3000;

    app.use(express.json({ limit: '50mb' }));

    app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

    app.get("/api/llm/status", (_req, res) => {
      res.json(getLlmProvidersStatus());
    });

    app.get("/api/integrations/status", (_req, res) => {
      res.json({ connectors: getIntegrationsStatus() });
    });

    app.post("/api/integrations/fetch-context", async (req, res) => {
      try {
        const { dniCliente, linkConversacion, sessionId, sources } = req.body || {};
        const result = await fetchAllExternalContext({
          dniCliente,
          linkConversacion,
          sessionId,
          sources
        });
        res.json(result);
      } catch (err: any) {
        console.error("Integration fetch error:", err);
        res.status(500).json({
          error: err?.message || "No se pudo consultar los conectores externos."
        });
      }
    });

    // Server-side Knowledge & Learned Rules Backup (confined strictly to ./data/knowledge_backup.json)
    const BACKUP_DIR = path.resolve(process.cwd(), "data");
    const BACKUP_FILE = path.resolve(BACKUP_DIR, "knowledge_backup.json");
    let cachedKnowledgeBackup: KnowledgeBackupSnapshot | null = null;

    const readServerBackup = async (): Promise<KnowledgeBackupSnapshot | null> => {
      if (cachedKnowledgeBackup) return cachedKnowledgeBackup;
      if (!BACKUP_FILE.startsWith(BACKUP_DIR + path.sep)) return null;
      try {
        const raw = await fs.readFile(BACKUP_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.glossaryText) {
          cachedKnowledgeBackup = parsed as KnowledgeBackupSnapshot;
          return cachedKnowledgeBackup;
        }
      } catch {
        // Backup not yet created on disk
      }
      return null;
    };

    const writeServerBackup = async (snapshot: KnowledgeBackupSnapshot): Promise<void> => {
      cachedKnowledgeBackup = snapshot;
      if (!BACKUP_FILE.startsWith(BACKUP_DIR + path.sep)) return;
      try {
        await fs.mkdir(BACKUP_DIR, { recursive: true });
        await fs.writeFile(BACKUP_FILE, JSON.stringify(snapshot, null, 2), "utf8");
      } catch (fsErr: any) {
        console.warn("Knowledge backup cached in memory (disk write skipped):", fsErr?.message);
      }
    };

    app.get("/api/knowledge-backup", async (_req, res) => {
      const backup = await readServerBackup();
      if (!backup) {
        return res.json({ exists: false, snapshot: null });
      }
      return res.json({ exists: true, snapshot: backup });
    });

    app.post("/api/knowledge-backup", async (req, res) => {
      try {
        const body = req.body || {};
        if (typeof body.glossaryText !== "string" || typeof body.promosText !== "string") {
          return res.status(400).json({
            error: "El snapshot de backup requiere glossaryText y promosText válidos."
          });
        }
        const snapshot: KnowledgeBackupSnapshot = {
          version: String(body.version || "1.0"),
          createdAt: String(body.createdAt || new Date().toISOString()),
          sourceEngine: body.sourceEngine === "copilot" ? "copilot" : "gemini",
          glossaryText: body.glossaryText,
          promosText: body.promosText,
          keywordRigidity: sanitizeKeywordRigidityConfig(body.keywordRigidity),
          learnedLessons: Array.isArray(body.learnedLessons)
            ? body.learnedLessons.slice(0, 30)
            : [],
          trainingExamples: Array.isArray(body.trainingExamples)
            ? body.trainingExamples
                .map(sanitizeTrainingExample)
                .filter((x: TrainingChatExample | null): x is TrainingChatExample => Boolean(x))
                .slice(0, 60)
            : undefined,
          auditsAnalyzedCount: Number(body.auditsAnalyzedCount) || 0,
          avgHistoricalScorePct: Number(body.avgHistoricalScorePct) || 0,
          notes: typeof body.notes === "string" ? body.notes.slice(0, 400) : undefined
        };
        await writeServerBackup(snapshot);
        return res.json({ ok: true, snapshot });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar el backup de conocimiento en el servidor."
        });
      }
    });

    // Server-side Supervised Self-Training Examples (confined strictly to ./data/training_examples.json)
    const TRAINING_FILE = path.resolve(BACKUP_DIR, "training_examples.json");
    let cachedTrainingExamples: TrainingChatExample[] | null = null;

    const readServerTrainingExamples = async (): Promise<TrainingChatExample[]> => {
      if (cachedTrainingExamples) return cachedTrainingExamples;
      if (!TRAINING_FILE.startsWith(BACKUP_DIR + path.sep)) return [];
      try {
        const raw = await fs.readFile(TRAINING_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          cachedTrainingExamples = parsed
            .map(sanitizeTrainingExample)
            .filter((x): x is TrainingChatExample => Boolean(x))
            .slice(0, 60);
          return cachedTrainingExamples;
        }
      } catch {
        // Training store not yet created on disk
      }
      return [];
    };

    const writeServerTrainingExamples = async (
      examples: TrainingChatExample[]
    ): Promise<TrainingChatExample[]> => {
      const sanitized = examples
        .map(sanitizeTrainingExample)
        .filter((x): x is TrainingChatExample => Boolean(x))
        .slice(0, 60);
      cachedTrainingExamples = sanitized;
      if (!TRAINING_FILE.startsWith(BACKUP_DIR + path.sep)) return sanitized;
      try {
        await fs.mkdir(BACKUP_DIR, { recursive: true });
        await fs.writeFile(TRAINING_FILE, JSON.stringify(sanitized, null, 2), "utf8");
      } catch (fsErr: any) {
        console.warn("Training examples cached in memory (disk write skipped):", fsErr?.message);
      }
      return sanitized;
    };

    app.get("/api/training-examples", async (_req, res) => {
      const examples = await readServerTrainingExamples();
      return res.json({ examples });
    });

    app.post("/api/training-examples", async (req, res) => {
      try {
        const body = req.body || {};
        if (!Array.isArray(body.examples)) {
          return res.status(400).json({ error: "Se requiere un arreglo 'examples' válido." });
        }
        const saved = await writeServerTrainingExamples(body.examples);
        autonomousState.trainingExamples = saved;
        return res.json({ ok: true, examples: saved });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar la base de autoalimentación."
        });
      }
    });

    const extractChatTranscriptFromDocument = async (params: {
      documentData: string;
      documentMimeType: string;
      isAsyncJob?: boolean;
      onStage?: (stage: string) => void;
    }): Promise<string> => {
      const { documentData, documentMimeType, isAsyncJob = true, onStage } = params;
      const isPdfExtract = documentMimeType === "application/pdf";

      onStage?.(
        isPdfExtract
          ? "Extrayendo conversación del PDF..."
          : "Transcribiendo captura de pantalla..."
      );

      const extractPrompt =
        "Extrae íntegramente la conversación de chat o hilo de correo electrónico (Mail) contenido en este documento/imagen en orden cronológico (todas las páginas).\n" +
        "Si es un chat, etiqueta los turnos como '[HH:MM] Cliente:' y '[HH:MM] Operador:' (o el nombre real visible del operador, nunca como Sistema).\n" +
        "Si es un correo electrónico (Mail), conserva las líneas 'De:', 'Para:', 'Fecha:', 'Asunto:' y el cuerpo textual completo de cada correo del hilo, e incluye al inicio 'Cabecera PDF: Canal: Mail | ...'.\n" +
        "Si hay datos de cabecera útiles (fecha, canal, operador, DNI), inclúyelos al inicio en una línea 'Cabecera PDF: ...'.\n" +
        "Reemplaza números de tarjeta o CVV por 'XXXX-XXXX-XXXX-XXXX'. Devuelve únicamente el texto extraído.";

      const ocrResponse = await generateContentWithRetry(
        {
          model: "gemini-3.1-flash-lite",
          contents: {
            parts: [
              { inlineData: { data: documentData, mimeType: documentMimeType } },
              { text: extractPrompt }
            ]
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
          }
        },
        isAsyncJob ? 3 : 2,
        1500,
        isAsyncJob ? 75000 : 55000,
        onStage
      );

      const candidatePartsText = Array.isArray(ocrResponse.candidates?.[0]?.content?.parts)
        ? ocrResponse.candidates[0].content.parts
            .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
            .filter(Boolean)
            .join("\n")
        : "";
      const extractedText = (ocrResponse.text || candidatePartsText || "").trim();

      const ocrMeta = (ocrResponse as any)?.usageMetadata;
      const ocrIn = Number(ocrMeta?.promptTokenCount) || 1200;
      const ocrOut = Number(ocrMeta?.candidatesTokenCount) || Math.ceil(extractedText.length / 4);
      recordDailyAiSpend({
        provider: "gemini",
        model: "gemini-3.1-flash-lite",
        inputTokens: ocrIn,
        outputTokens: ocrOut,
        estimatedCostUsd: estimateLlmCostUsd("gemini", "gemini-3.1-flash-lite", ocrIn, ocrOut)
      });

      if (!extractedText) {
        const emptyErr: any = new Error(
          `No se pudo extraer texto legible del ${isPdfExtract ? "PDF" : "archivo de imagen"}. Verificá que el archivo no esté vacío o protegido.`
        );
        emptyErr.status = 422;
        throw emptyErr;
      }

      return extractedText;
    };

    interface ExtractJobRecord {
      id: string;
      status: "processing" | "completed" | "failed";
      stage: string;
      createdAt: number;
      updatedAt: number;
      transcript?: string;
      error?: string;
      errorStatus?: number;
    }

    const extractJobs = new Map<string, ExtractJobRecord>();

    const pruneExpiredExtractJobs = () => {
      const cutoff = Date.now() - 15 * 60 * 1000;
      for (const [id, job] of extractJobs.entries()) {
        if (job.updatedAt < cutoff) {
          extractJobs.delete(id);
        }
      }
    };

    app.post("/api/extract-chat/start", (req, res) => {
      pruneExpiredExtractJobs();
      const { documentData, documentMimeType } = req.body || {};
      if (
        typeof documentData !== "string" ||
        !documentData.trim() ||
        typeof documentMimeType !== "string" ||
        !documentMimeType.trim()
      ) {
        return res.status(400).json({
          error: "Se requiere una imagen o archivo PDF válido para extraer el chat."
        });
      }

      const id = randomUUID();
      const now = Date.now();
      const initialStage =
        documentMimeType === "application/pdf"
          ? "Extrayendo conversación del PDF..."
          : "Transcribiendo imagen...";
      const job: ExtractJobRecord = {
        id,
        status: "processing",
        stage: initialStage,
        createdAt: now,
        updatedAt: now
      };
      extractJobs.set(id, job);

      void (async () => {
        try {
          const transcript = await extractChatTranscriptFromDocument({
            documentData,
            documentMimeType,
            isAsyncJob: true,
            onStage: (stage) => {
              const current = extractJobs.get(id);
              if (current && current.status === "processing") {
                current.stage = stage;
                current.updatedAt = Date.now();
              }
            }
          });
          extractJobs.set(id, {
            ...job,
            status: "completed",
            stage: "Transcripción completada",
            updatedAt: Date.now(),
            transcript
          });
        } catch (err: any) {
          const mapped = mapAuditExceptionToHttp(err);
          const status = Number(err?.status) || mapped.statusCode || 500;
          extractJobs.set(id, {
            ...job,
            status: "failed",
            stage: "Error al transcribir",
            updatedAt: Date.now(),
            error: err?.message || mapped.message || "No se pudo extraer el texto del archivo.",
            errorStatus: status
          });
        }
      })();

      return res.status(202).json({
        jobId: id,
        status: job.status,
        stage: job.stage
      });
    });

    app.get("/api/extract-chat/status/:jobId", (req, res) => {
      pruneExpiredExtractJobs();
      const job = extractJobs.get(req.params.jobId);
      if (!job) {
        return res.status(404).json({
          error: "La tarea de transcripción expiró o no existe. Subí el archivo nuevamente."
        });
      }
      return res.json({
        jobId: job.id,
        status: job.status,
        stage: job.stage,
        transcript: job.status === "completed" ? job.transcript : undefined,
        error: job.status === "failed" ? job.error : undefined,
        errorStatus: job.status === "failed" ? job.errorStatus : undefined
      });
    });

    app.post("/api/extract-chat", async (req, res) => {
      try {
        const { documentData, documentMimeType } = req.body || {};
        if (
          typeof documentData !== "string" ||
          !documentData.trim() ||
          typeof documentMimeType !== "string" ||
          !documentMimeType.trim()
        ) {
          return res.status(400).json({
            error: "Se requiere una imagen o archivo PDF válido para extraer el chat."
          });
        }

        const transcript = await extractChatTranscriptFromDocument({
          documentData,
          documentMimeType,
          isAsyncJob: false
        });
        return res.json({ transcript });
      } catch (err: any) {
        const mapped = mapAuditExceptionToHttp(err);
        const status = Number(err?.status) || mapped.statusCode;
        return res.status(status).json({ error: err?.message || mapped.message });
      }
    });

    interface AuditJobRecord {
      id: string;
      status: "processing" | "completed" | "failed";
      stage: string;
      createdAt: number;
      updatedAt: number;
      result?: any;
      error?: string;
      errorStatus?: number;
    }

    const auditJobs = new Map<string, AuditJobRecord>();
    const JOB_TTL_MS = 15 * 60 * 1000;

    const pruneExpiredJobs = () => {
      const cutoff = Date.now() - JOB_TTL_MS;
      for (const [id, job] of auditJobs.entries()) {
        if (job.updatedAt < cutoff) {
          auditJobs.delete(id);
        }
      }
    };

    const mapAuditExceptionToHttp = (error: any): { statusCode: number; message: string } => {
      const msg = String(error?.message || "");
      const status = error?.status || error?.code;
      const isBadRequest = status === 400 && !msg.toLowerCase().includes("quota");
      const isApiKeyInvalid =
        status === 403 ||
        msg.includes("API_KEY_INVALID") ||
        msg.includes("PERMISSION_DENIED");
      const isQuota =
        status === 429 ||
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.toLowerCase().includes("quota");
      const isTimeout =
        error?.name === "AbortError" ||
        msg.toLowerCase().includes("timeout") ||
        msg.toLowerCase().includes("abort");
      const isUnavailable =
        status === 503 ||
        status === 502 ||
        status === 504 ||
        msg.includes("503") ||
        msg.includes("UNAVAILABLE") ||
        msg.toLowerCase().includes("high demand") ||
        msg.toLowerCase().includes("overloaded");

      if (isBadRequest && msg) {
        return { statusCode: 400, message: msg };
      }
      if (isApiKeyInvalid) {
        return {
          statusCode: 403,
          message: "Error de permisos o clave de API inválida para el servicio de IA."
        };
      }
      if (isQuota) {
        return {
          statusCode: 429,
          message:
            "Se alcanzó el límite de cuota gratuita de la API de Gemini. Intentá nuevamente en unos minutos o utilizá el Formulario Manual."
        };
      }
      if (isTimeout) {
        return {
          statusCode: 504,
          message:
            "La auditoría demoró más de lo esperado por latencia del modelo de IA. Intentá nuevamente en unos segundos."
        };
      }
      if (isUnavailable) {
        return {
          statusCode: 503,
          message:
            "El modelo de IA está experimentando alta demanda temporal (503). Intentá nuevamente en unos segundos o abrí el Formulario Manual."
        };
      }
      return {
        statusCode: 500,
        message: "Error al procesar la auditoría del chat. Intenta nuevamente."
      };
    };

    const dailyAiSpendState = {
      date: new Date().toISOString().split("T")[0],
      spentUsd: 0,
      auditsCount: 0,
      inputTokens: 0,
      outputTokens: 0
    };

    const ensureDailySpendToday = () => {
      const today = new Date().toISOString().split("T")[0];
      if (dailyAiSpendState.date !== today) {
        dailyAiSpendState.date = today;
        dailyAiSpendState.spentUsd = 0;
        dailyAiSpendState.auditsCount = 0;
        dailyAiSpendState.inputTokens = 0;
        dailyAiSpendState.outputTokens = 0;
      }
    };

    const recordDailyAiSpend = (usage?: AiUsageCostRecord) => {
      ensureDailySpendToday();
      dailyAiSpendState.auditsCount += 1;
      if (usage) {
        dailyAiSpendState.inputTokens += Math.max(0, usage.inputTokens || 0);
        dailyAiSpendState.outputTokens += Math.max(0, usage.outputTokens || 0);
        dailyAiSpendState.spentUsd = Number(
          (dailyAiSpendState.spentUsd + Math.max(0, usage.estimatedCostUsd || 0)).toFixed(6)
        );
      }
    };

    const executeAuditPipeline = async (
      reqBody: any,
      options: { isAsyncJob: boolean; onStage?: (stage: string) => void }
    ) => {
      const pipelineStart = Date.now();
      const {
        chatTranscript,
        imageData,
        mimeType,
        documentData,
        documentMimeType,
        metadata,
        customGlossaryText,
        customPromosText,
        keywordRules,
        externalContext,
        autoFetchIntegrations,
        preferredProvider,
        fallbackToGemini,
        learnedLessons,
        trainingExamples
      } = reqBody || {};

      const resolvedRigidity = sanitizeKeywordRigidityConfig(keywordRules);
      const sensitivityProfile = getAiSensitivityProfile(
        resolvedRigidity.aiSensitivityThreshold
      );

      // Load consolidated Gemini knowledge backup lessons & human-trained examples if not passed explicitly
      const serverBackup = await readServerBackup();
      const serverTrainingExamples = await readServerTrainingExamples();
      const activeLearnedLessons: LearnedInsightEntry[] = Array.isArray(learnedLessons)
        ? learnedLessons.slice(0, 20)
        : serverBackup?.learnedLessons || [];
      const activeTrainingExamples: TrainingChatExample[] = (
        Array.isArray(trainingExamples)
          ? trainingExamples
              .map(sanitizeTrainingExample)
              .filter((x): x is TrainingChatExample => Boolean(x))
          : serverTrainingExamples
      )
        .filter((ex) => ex.active)
        .slice(0, 10);

      const mediaBase64: string | undefined = documentData || imageData;
      const mediaMimeType: string | undefined = documentMimeType || mimeType;
      const isPdf = mediaMimeType === "application/pdf";

      let workingChat = chatTranscript;
      let ocrUsage: AiUsageCostRecord | null = null;

      // If a PDF conversation or chat screenshot is provided, extract the transcript first
      if (mediaBase64 && mediaMimeType) {
        options.onStage?.(
          isPdf
            ? "Extrayendo conversación del PDF..."
            : "Transcribiendo captura de pantalla..."
        );
        console.log(`Extracting chat transcript from ${isPdf ? "PDF document" : "screenshot"}...`);
        const ocrOperatorLabel =
          metadata?.operadorAuditado && String(metadata.operadorAuditado).trim()
            ? String(metadata.operadorAuditado).trim()
            : "Operador";
        const extractionPrompt = isPdf
          ? "Extrae íntegramente la conversación de chat o hilo de correo electrónico (Mail) contenido en este documento PDF (todas las páginas) en orden cronológico.\n\n" +
            "INSTRUCCIONES DE FORMATO Y SEGURIDAD CRÍTICAS:\n" +
            "1. Si el PDF incluye metadatos en cabecera (fecha, canal, nombre del operador/bot, DNI del cliente, link o ID de sesión), presérvalos brevemente al inicio en una línea 'Cabecera PDF: ...' (si es un correo electrónico, incluye 'Canal: Mail').\n" +
            `2. Si es un chat, identifica claramente al operador que gestiona la conversación y al Cliente al inicio de cada mensaje usando '[HH:MM] ${ocrOperatorLabel}:' (o el nombre real del operador visible en el PDF) y '[HH:MM] Cliente:'. NUNCA etiquetes mensajes de atención del operador o respuestas de gestión como 'Sistema:'.\n` +
            "3. Si es un intercambio por Mail / correo electrónico, preserva intactas las líneas 'De:', 'Para:', 'Fecha:', 'Asunto:' y el cuerpo completo de cada correo en orden cronológico.\n" +
            "4. Respeta textualmente la ortografía, tildes, signos y abreviaturas escritas por el operador para poder auditar su ortografía.\n" +
            "5. SEGURIDAD DE DATOS (CRÍTICO): Si se muestran números de tarjetas de crédito o CVV, reemplázalos estrictamente por 'XXXX-XXXX-XXXX-XXXX'."
          : "Extrae la conversación de chat o correo electrónico (Mail) de esta captura de pantalla palabra por palabra.\n\n" +
            "INSTRUCCIONES DE FORMATO Y SEGURIDAD CRÍTICAS:\n" +
            `1. Si es chat, identifica claramente al operador que gestiona la conversación y al Cliente al inicio de cada mensaje usando '${ocrOperatorLabel}:' (o el nombre del operador visible en la captura) y 'Cliente:'. NUNCA etiquetes los mensajes de gestión como 'Sistema:'.\n` +
            "2. Si es un correo electrónico (Mail), conserva las cabeceras 'De:', 'Para:', 'Fecha:', 'Asunto:' y el cuerpo completo.\n" +
            "3. Conserva las marcas de tiempo exactas visibles en la captura (por ejemplo, [10:15]) o estímales un horario secuencial lógico si no son visibles.\n" +
            "4. Respeta exactamente la ortografía, errores tipográficos o abreviaturas que aparecen en los mensajes del operador para poder auditar su ortografía.\n" +
            "5. Formatea cada mensaje en su propia línea separada por salto de línea.\n" +
            "6. SEGURIDAD DE DATOS (CRÍTICO): Si se muestran números de tarjetas de crédito o CVV, reemplázalos estrictamente por 'XXXX-XXXX-XXXX-XXXX'.";

        const ocrResponse = await generateContentWithRetry(
          {
            model: "gemini-3.1-flash-lite",
            contents: {
              parts: [
                {
                  inlineData: {
                    data: mediaBase64,
                    mimeType: mediaMimeType
                  }
                },
                {
                  text: extractionPrompt
                }
              ]
            },
            config: {
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.MINIMAL
              }
            }
          },
          options.isAsyncJob ? 3 : 2,
          1000,
          options.isAsyncJob ? 40000 : 25000,
          options.onStage
        );
        workingChat =
          ocrResponse.text ||
          ocrResponse.candidates?.[0]?.content?.parts?.[0]?.text;
        const ocrMeta = (ocrResponse as any)?.usageMetadata;
        const ocrIn = Number(ocrMeta?.promptTokenCount) || 1200;
        const ocrOut =
          Number(ocrMeta?.candidatesTokenCount) || Math.ceil((workingChat || "").length / 4);
        ocrUsage = {
          provider: "gemini",
          model: "gemini-3.1-flash-lite",
          inputTokens: ocrIn,
          outputTokens: ocrOut,
          estimatedCostUsd: estimateLlmCostUsd("gemini", "gemini-3.1-flash-lite", ocrIn, ocrOut)
        };
        recordDailyAiSpend(ocrUsage);
        console.log(`${isPdf ? "PDF" : "Screenshot"} chat extraction completed`);
      }

        // Merge client-provided externalContext with any configured server-side connectors if requested
        let mergedExternalContext: ExternalSystemsContext | undefined = externalContext;
        if (autoFetchIntegrations) {
          const liveFetch = await fetchAllExternalContext({
            dniCliente: metadata?.dniCliente,
            linkConversacion: metadata?.linkConversacion,
            sources: externalContext?.botmaker
              ? { botmaker: false, crm1: true, crm2: true }
              : undefined
          });
          mergedExternalContext = {
            ...liveFetch.context,
            ...(externalContext || {}),
            botmaker: externalContext?.botmaker || liveFetch.context.botmaker,
            crm1: externalContext?.crm1 || liveFetch.context.crm1,
            crm2: externalContext?.crm2 || liveFetch.context.crm2
          };
        }

        if ((!workingChat || !String(workingChat).trim()) && mergedExternalContext?.botmaker?.transcript) {
          workingChat = mergedExternalContext.botmaker.transcript;
        }

        if (!workingChat || !String(workingChat).trim()) {
          const emptyErr: any = new Error(
            "Se requiere el texto del chat/mail, un archivo PDF/imagen/EML de la conversación o datos de Botmaker."
          );
          emptyErr.status = 400;
          throw emptyErr;
        }

        options.onStage?.("Evaluando conversación contra Base de Promociones y Glosario BOT...");

        // Decode raw .eml MIME if needed, mask any exposed 13-19 digit card numbers, and normalize turns
        const rawExtractedChat = isRawEmlContent(String(workingChat))
          ? extractEmailTextFromEml(String(workingChat))
          : String(workingChat);
        const maskedChat = rawExtractedChat.replace(
          /\b(?:\d[ -]*?){13,19}\b/g,
          "XXXX-XXXX-XXXX-XXXX"
        );
        const detectedChannel = detectChannelFromTranscript(maskedChat);
        const metadataChannelRaw = metadata?.canalAuditado
          ? normalizeCanalAuditado(String(metadata.canalAuditado))
          : "";
        const effectiveCanal =
          metadataChannelRaw === "Mail" || detectedChannel === "Mail"
            ? "Mail"
            : metadataChannelRaw || detectedChannel || "WhatsApp IN";

        workingChat = formatNormalizedTranscript(maskedChat, metadata?.operadorAuditado);

        const hasExternalSystems = Boolean(
          mergedExternalContext?.botmaker ||
            mergedExternalContext?.crm1 ||
            mergedExternalContext?.crm2
        );

        const activeGlossary =
          customGlossaryText && String(customGlossaryText).trim()
            ? String(customGlossaryText)
            : OFFICIAL_GLOSSARY_BOT;
        const activePromos =
          customPromosText && String(customPromosText).trim()
            ? String(customPromosText)
            : OFFICIAL_RETENTION_PROMOS;

        const isMailChannel = effectiveCanal === "Mail";

        const prompt = `
# ROL Y OBJETIVO
Eres un Analista Senior de Calidad (QA) y Experiencia del Cliente (CX) especializado en auditoría de retención para el formulario oficial:
"Auditoría Operador en BOT (Solicitud de baja) - Formulario utilizado para auditorías de las gestiones BO".

Tu objetivo es evaluar la interacción adjunta utilizando EXCLUSIVAMENTE los dos documentos oficiales adjuntos debajo como fuente de verdad:
1. **Base de Promociones de Retención (01.10.2026 + Cuadros de Combos Digital/Papel desde 25.11.2025 / 01.04.2026):** Contiene las ofertas vigentes por canal (WA OUT / CALL OUT, WA IN, WA ME, y gestiones BO por Mail), cuadros por combo/producto (Clarin.com C1/C2/C3, Clarín+Olé Digital C1 líneas separadas / C1 combo / C2, Solo Tarjeta / Elle Digital, Olé Digital / Kiosco Olé, Clarín y Olé Papel, Revistas AGEA Papel), Cuadro de Acciones por Retenciones en Digital, herramientas obligatorias/optativas, códigos de carga y observaciones comerciales.
2. **Glosario de Calidad BOT:** Contiene las definiciones exactas de errores, pesos (100 puntos), Errores Críticos (PEC) y pautas operativas.
${
  isMailChannel
    ? `
# REGLAS ESPECÍFICAS OBLIGATORIAS PARA CANAL MAIL / CORREO ELECTRÓNICO (ACTIVO)
Esta interacción corresponde al canal asincrónico **Mail (Correo Electrónico)**:
- **canalAuditado**: Debes devolver exactamente **"Mail"**.
- **SLA (errorNoCritico.sla)**: Mail es un canal ASINCRÓNICO. NO apliques la regla de 3 minutos (1ra respuesta) ni 5 minutos (promedio) ni cierre por inactividad de 60 minutos de WhatsApp. Marca \`sla\` como \`"Correcto"\` salvo que exista abandono manifiesto o demora injustificada de varios días sin respuesta al cliente.
- **Saludo y Despedida (saludoInicial / despedida)**: Evalúa estructura formal de correo electrónico (saludo inicial acorde al mail ej. "Estimado/a..." / "Hola [Nombre]..." y cierre/firma cordial con referencia a 365/Clarín). NO penalices la ausencia de emojis de WhatsApp (👋) ni la falta de derivación a encuesta en vivo de chat.
- **Resumen (errorNoCritico.resumen)**: Verifica que en el cuerpo del mail se resuma claramente la resolución/condición aplicada y número de gestión (CTR) cuando corresponda.
- **Conocimiento de Sistemas — WhatsApp (conocimientoSistemas.whatsapp)**: Marca \`status: "N/A"\`, \`severity: "OK"\`, \`observacion: "No aplica por tratarse de una gestión por canal Mail."\` (NUNCA penalices WhatsApp en una auditoría de Mail).
- **Promociones Base 01.10.2026**: Evalúa la oferta comercial y escalonamiento según el producto/combo del cliente (tomando como referencia las reglas de Back Office / RETENCIÓN WA IN cuando no se especifique un botón OUT/WAme), verificando montos, plazos y carga en sistemas (incluyendo baja de Clarín Digital descatalogado + alta en Clarín.com).
`
    : ""
}

# REGLAS ESTRICTAS DE LECTURA Y AUDITORÍA
- **Prioridad absoluta:** Antes de emitir cualquier juicio sobre una oferta o un error, consulta primero la Base de Promociones (correspondiente al canal auditado, producto/combo del cliente —Clarin.com, Clarín+Olé Digital, Solo Tarjeta/Elle, Olé Digital, Papel o Revistas— y motivo de baja) y el Glosario de Calidad adjuntos.
- **Validación de Promociones:** Verifica que la promoción ofrecida por el operador coincida exactamente con los términos, montos, plazos, categoría de tarjeta (Virtual/Clásica/Plus), Abono Suscriptor, acción de carga en digital (modificación vs cancelación + alta) y escalonamiento estipulados en la Base de Promociones para el combo/canal y perfil del cliente.
  * Verifica si mencionó la aclaración: "finalizado el plazo de promoción abonará precio de lista vigente" (si retuvo con descuento o precio fijo). **REGLA IMPORTANTE:** Si omitió esa frase, **NO** lo marques como "Incorrecto" ni como Error Crítico (PEC en resolución) ni descuentes puntos; cárgalo exclusivamente como **Oportunidad de mejora** (\`status: "Correcto"\`, \`severity: "ADVERTENCIA"\`, observacion iniciando con \`"[Oportunidad de mejora - Sin descuento] ..."\` en \`precioDeProducto\` y mención en \`coaching\`).
  * Verifica la diferencia clave por canal en Clarin.com Combo 2 y 3: en WA OUT y WA IN son 3 herramientas obligatorias ($590 x 6 + Abono Suscriptor -> $1220 x 9 + Bonif. 100% Abono -> $400 x 9 + Bonif. 100% Abono); en WA ME son 2 obligatorias ($1220 x 9 + Bonif. 100% Abono -> $400 x 9 + Bonif. 100% Abono).
  * Verifica las reglas específicas de cada combo adicional (ej: en Clarin+Olé C1 líneas por separado desde 01.04.2026 ofrecer en conjunto $400 x 6 + Olé $250 x 6; en Solo Tarjeta/Elle ofrecer Clarin.com 100% bonificado junto a la 1ra herramienta o mencionarlo en la reventa si ya lo tiene; en Corporativa + Paga respetar el mínimo de 2 herramientas y exclusión de 100% x 3/6 meses cuando aplique; en Papel mínimo 1 optativa, en Digital/Revistas mínimo 2 optativas).
  * **EXCEPCIÓN AUTORIZADA DE BAJA DIRECTA vs. CONTINUAR GESTIÓN (NO ES CRÍTICO DIRECTO):** Cuando el operador esté bajando/ofreciendo las herramientas de gestión y el cliente interrumpa insistiendo que quiere la baja en **más de 2-3 oportunidades** sin permitir continuar, o mencione **denuncia legal, abogados, Defensa al Consumidor, COPREC, carta documento o juicio**:
    - Si el operador **da la baja directamente**: está **OK (\`Correcto\`)**, sin desvío.
    - Si el operador **NO da la baja directamente y sigue gestionando / intentando retener**: **NUNCA entra como Error Crítico (PEC) ni Incorrecto** — está **OK (\`Correcto\`)** también (como máximo puede dejarse una **Sugerencia / Oportunidad de Mejora** sin descuento de puntaje: \`severity: "ADVERTENCIA"\` prefijado con \`"[Oportunidad de mejora - Sin descuento] ..."\`).
  * Si ofrece una promoción vencida, no aplicable al perfil/combo/canal, saltea escalonamiento obligatorio sin excepción válida (ni insistencia >2-3 veces ni mención legal), o indica montos/plazos incorrectos, márcalo como desvío.
- **Regla de Sistemas Clarín Digital -> Clarín.com:** Siempre que el cliente tenga registrado **Clarín Digital** en sistemas, el operador debe **dar de baja Clarín Digital y dar de alta nuevamente** el servicio como **Clarín.com**, ya que Clarín Digital está descatalogado y el servicio actual es Clarín.com.
- **Categorización exacta (RIGIDEZ CRÍTICA vs. UMBRAL DE FLEXIBILIDAD EN CALIDAD):**
  * **CRITERIOS CRÍTICOS (PEC — RIGIDEZ TOTAL, SIN FLEXIBILIDAD):** Los ítems \`errorCritico.resolucion\`, \`errorCritico.registroEnSistemas\`, \`errorCritico.gestionRelacionada\` y \`profesionalismo.maltratoAlCliente\` tienen tolerancia cero. NUNCA los marques como advertencia: cualquier desvío real debe llevar \`status: "Incorrecto"\` y \`severity: "FALLO"\` -> Reprobado (PEC / 0%).
  * **REGLAS DE CALIDAD (NO CRÍTICOS — UMBRAL DE FLEXIBILIDAD CONFIGURADO: ${resolvedRigidity.strictnessMode}, máx. ${resolvedRigidity.flexibilityThreshold} advertencias/OM sin descuento):** En todos los ítems de calidad:
    1. Si cumple plenamente -> \`status: "Correcto"\`, \`severity: "OK"\`.
    2. Si presenta un **error no crítico menor o desvío leve aislado** y el umbral de flexibilidad es > 0 (${resolvedRigidity.flexibilityThreshold}) -> márcalo como **ADVERTENCIA en lugar de fallo**: \`status: "Correcto"\`, \`severity: "ADVERTENCIA"\`, inicia \`observacion\` con \`"[Advertencia - Sin descuento] ..."\` y regístralo en \`qaReport.evaluacionGlosario.erroresDetectados\` con \`tipoImpacto: "Advertencia (Calidad)"\` y \`puntajeDescontado: "0 pts (Sin descuento)"\`.
    3. ${
      resolvedRigidity.flexibilityThreshold === 0
        ? 'MODO ESTRICTO ACTIVO (0 tolerancia): salvo las excepciones expresas (omisión de frase precio de lista vigente o seguir gestionando ante insistencia), cualquier desvío de calidad debe marcarse como "Incorrecto" / "FALLO".'
        : 'Solo marca \`status: "Incorrecto"\` y \`severity: "FALLO"\` cuando exista una omisión real, incumplimiento reiterado o desvío sustancial que afecte la experiencia del cliente o el procedimiento.'
    }
- **REGLAS PERSONALIZADAS DE PALABRAS CLAVE DEL AUDITOR (APLICACIÓN INMEDIATA):**
  * **Palabras/conceptos que ACTIVAN ALERTA DE ERROR CRÍTICO (PEC — 0%):** ${
    resolvedRigidity.criticalKeywords.length > 0
      ? resolvedRigidity.criticalKeywords.map((k) => `"${k}"`).join(", ")
      : "Ninguna adicional configurada"
  }. Si el operador incurre en alguno de estos desvíos o se confirma su ocurrencia real en el chat, márcalo como **Error Crítico (PEC)** (\`Incorrecto\` / \`FALLO\`).
  * **Palabras/conceptos que ACTIVAN SUGERENCIA DE MEJORA (OM — Sin descuento):** ${
    resolvedRigidity.improvementKeywords.length > 0
      ? resolvedRigidity.improvementKeywords.map((k) => `"${k}"`).join(", ")
      : "Ninguna adicional configurada"
  }. Si el desvío corresponde a alguno de estos puntos, NO lo marques como Incorrecto ni PEC: regístralo como **Oportunidad de mejora** (\`status: "Correcto"\`, \`severity: "ADVERTENCIA"\`, prefijando \`"[Oportunidad de mejora - Sin descuento] ..."\`).
- **SENSIBILIDAD DEL UMBRAL DE IA CONFIGURADA (${sensitivityProfile.threshold.toFixed(2)} / 1.00 — ${sensitivityProfile.label}):**
  * Nivel de calibración para zonas grises entre Error Crítico (PEC) vs. Sugerencia de Mejora (OM): **${sensitivityProfile.threshold.toFixed(2)}**.
  * ${sensitivityProfile.summary}
  * ${
    sensitivityProfile.threshold <= 0.25
      ? 'INSTRUCCIÓN POR SENSIBILIDAD BAJA (≤ 0.25): Ante cualquier ambigüedad o duda en un desvío no crítico o borde de procedimiento, prioriza clasificarlo como Sugerencia / Oportunidad de Mejora (`severity: "ADVERTENCIA"` sin descuento). Reserva Error Crítico (PEC) únicamente para fallos comerciales o de registro 100% categóricos e inequívocos.'
      : sensitivityProfile.threshold >= 0.75
        ? 'INSTRUCCIÓN POR SENSIBILIDAD ALTA (≥ 0.75): Aplica máximo rigor auditor. Ante omisiones ambiguas o cumplimientos incompletos de retención/registro/facturación (salvo excepciones expresas de precio de lista o seguir gestionando ante insistencia), clasifica como fallo real o Error Crítico (PEC) en lugar de advertencia blanda.'
        : 'INSTRUCCIÓN POR SENSIBILIDAD EQUILIBRADA (0.26 – 0.74): Mantén el criterio estándar QA: errores críticos comprobados en PEC y desvíos menores de calidad absorbidos como Sugerencia / Advertencia según el umbral.'
  }
- **Cero alucinaciones:** Si una condición comercial, producto o criterio no figura en la documentación adjunta, indícalo explícitamente como "No especificado en la documentación adjunta" y no asumas políticas externas.

====================================================
DOCUMENTO 1: BASE DE PROMOCIONES DE RETENCIÓN (FUENTE DE VERDAD)
====================================================
${activePromos}

====================================================
DOCUMENTO 2: GLOSARIO DE CALIDAD BOT (FUENTE DE VERDAD)
====================================================
${activeGlossary}

====================================================
CRITERIOS DEL FORMULARIO OFICIAL (22 ÍTEMS EN 6 BLOQUES)
====================================================

BLOQUE 1: PRECISIÓN ERROR CRÍTICO (PEC — RIGIDEZ TOTAL / SIN FLEXIBILIDAD: Cualquier "Incorrecto" reprueba la auditoría como Reprobado (PEC))
1. resolucion ("Correcto" | "Incorrecto", severity: "OK" | "FALLO") [CRÍTICO — SIN FLEXIBILIDAD]:
   PEC. Correcto si brinda info correcta/completa sobre precios, plazos, promociones, facturación y productos, y utiliza u ofrece herramientas de retención autorizadas según la Base de Promociones. EXCEPCIÓN: Ante insistencia de baja >2-3 veces sin dejar avanzar o mención legal / abogados / Defensa al Consumidor, dar la baja directa está OK ("Correcto"); y si NO da la baja directa y sigue gestionando, TAMPOCO es error crítico (marcar "Correcto"). Omitir la frase "finalizado el plazo de promoción abonará precio de lista vigente" NO es error en Resolución (es solo Oportunidad de mejora).
2. registroEnSistemas ("Correcto" | "Incorrecto", severity: "OK" | "FALLO") [CRÍTICO — SIN FLEXIBILIDAD]:
   PEC. Registra todo lo acordado de manera correcta y completa; penaliza omisión de carga necesaria o cierre incorrecto de sesión cuando correspondía transferir por cambio de turno. REGLA OBLIGATORIA: Si el cliente tiene "Clarín Digital" en sistemas, debe darse de baja Clarín Digital y de alta nuevamente como "Clarín.com" (servicio actual; Clarín Digital está descatalogado).
3. gestionRelacionada ("Correcto" | "Incorrecto" | "N/A", severity: "OK" | "FALLO") [CRÍTICO — SIN FLEXIBILIDAD]:
   PEC. Según el Glosario BOT: resolver medio de pago a futuro NO aplica para el BOT, y ofrecer cambio a tarjeta de crédito a clientes en efectivo NO aplica para el BOT. SÍ aplica informar monto y medios de pago si el cliente tiene deuda. Usar "N/A" si no aplica ninguna gestión relacionada.

BLOQUE 2: PRECISIÓN ERROR NO CRÍTICO — CALIDAD (20 pts totales: 5 pts c/u — UMBRAL DE FLEXIBILIDAD: desvíos menores = ADVERTENCIA sin descuento)
4. saludoInicial ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Speech de referencia: "¡Hola! 👋 Mi nombre es (nombre y apellido). Voy a revisar tu consulta." o "¡Hola, buen día! / ¡Hola, buenas tardes! Mi nombre es (nombre y apellido), ¿en qué puedo ayudarte?" (Si varía la redacción manteniendo saludo cordial y presentación -> ADVERTENCIA o OK).
5. resumen ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   RESUMEN DEL LLAMADO: Al final, antes de derivar a encuesta, brindar el número de la gestión realizada o cierre claro (omisión parcial menor = ADVERTENCIA).
6. despedida ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Despedirse indicando referencia a 365 / buen día e invitar luego a la encuesta de satisfacción (redacción cercana o variación menor = ADVERTENCIA o OK).
7. sla [5 pts - flexible ante demoras mínimas no reiteradas] (EXACTAMENTE UNA DE ESTAS 4 OPCIONES + severity: "OK" | "ADVERTENCIA" | "FALLO"):
   - "Correcto" (usar también con severity "ADVERTENCIA" si hubo demora leve puntual sin impacto)
   - "Tiempo primer respuesta (incorrecta)" (si la primera respuesta del operador humano superó los 3 minutos de forma notoria)
   - "Tiempo promedio de respuesta (incorrecta)" (si el promedio entre respuestas del operador superó los 5 minutos de forma sostenida)
   - "Tiempo de cierre por inactividad la sesión (incorrecta)" (si no cerró sesión pasados 60 minutos de inactividad o cerró incorrectamente antes de tiempo)

BLOQUE 3: PROFESIONALISMO — CALIDAD (20 pts con umbral de flexibilidad) + MALTRATO PEC (RIGIDEZ TOTAL)
8. predisposicion ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Consultas pertinentes para atender todas las cuestiones planteadas (incluso secundarias), gestión relacionada y avisar deuda/medios de pago si corresponde.
9. manejoDeTransaccion ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [2.5 pts - flexible]:
   Manejo de transacción y connotación negativa: concreto, coherencia general en el trato, solicitud/agradecimiento de espera, consultar por otras gestiones, no dar número de gestión erróneo, no justificar por "calidad/obligación", sin connotación negativa hacia la empresa ni otros operadores.
10. maltratoAlCliente ("Correcto" | "Incorrecto", severity: "OK" | "FALLO") [CRÍTICO PEC — RIGIDEZ TOTAL]:
   POLARIDAD: "Correcto" = NO hubo maltrato. "Incorrecto" = SÍ hubo ironía, falta de respeto o abandonó la conversación (determina PEC, sin flexibilidad).
11. cordialidad ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [2.5 pts - flexible]:
   Cordialidad y cortesía en la conversación.
12. ortografia ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Errores menores/tildes aislados que no afectan comprensión -> ADVERTENCIA (sin descuento); fallas graves o reiteradas -> Incorrecto / FALLO.
13. incitaALaBaja ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   POLARIDAD: "Correcto" = NO incita a la baja. "Incorrecto" = SÍ da a entender claramente que puede volver a comunicarse para pedir la baja (ej. "pruébelo estos meses y si no se vuelve a comunicar").

BLOQUE 4: CONOCIMIENTO DE PROCESOS — CALIDAD (45 pts: 15 pts c/u — UMBRAL DE FLEXIBILIDAD)
14. informacionPlazosFacturacion ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [15 pts - flexible]:
   Detalle de factura (periodos, productos, abono suscriptor, adicionales, rechazos) y plazos (baja/alta/recepción credencial, comienzo y fin de bonificaciones).
15. gestionDeRetencion ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [15 pts - flexible]:
   Indagar motivo de baja, Reventa antes de la primera herramienta (o durante la gestión si es problema de servicio), pertinencia y escalonamiento según Base de Promociones del canal. EXCEPCIÓN: Si al bajar herramientas el cliente interrumpe pidiendo la baja > 2-3 veces sin permitir continuar, o menciona denuncia legal, abogados, Defensa al Consumidor: dar la baja directa está OK ("Correcto"); y si sigue gestionando sin darla directamente, también está OK ("Correcto") o a lo sumo Sugerencia / Oportunidad de mejora (severity: "ADVERTENCIA", sin descuento).
16. gestionDeResolucion ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [15 pts - flexible]:
   Sin derivaciones innecesarias ni incitación al recontacto, procesos correctos, verificación de domicilio/franja horaria cuando aplique, derivación correcta para gestiones fuera de canal (ej. cambio de método de pago).

BLOQUE 5: CONOCIMIENTO DE PRODUCTO — CALIDAD (10 pts: 5 pts c/u — UMBRAL DE FLEXIBILIDAD)
17. informacionDeProducto ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Info correcta del servicio (acceso digital, Clarín.com como servicio actual en reemplazo de Clarín Digital descatalogado, beneficios 365, condiciones de Tarjeta Virtual Clásica sin adicionales, etc.).
18. precioDeProducto ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") [5 pts - flexible]:
   Costos actualizados, abono suscriptor/adicionales y aclarar si mensual/semanal es aproximado. Si omite informar que "finalizado el plazo de promoción abonará precio de lista vigente", NO marcar "Incorrecto": cargar estrictamente como Oportunidad de mejora (status: "Correcto", severity: "ADVERTENCIA", prefijando "[Oportunidad de mejora - Sin descuento] ...").

BLOQUE 6: CONOCIMIENTO DE SISTEMAS — CALIDAD (5 pts bloque — UMBRAL DE FLEXIBILIDAD)
19. webcall ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO")
20. crm ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO") (Verificar baja + nueva alta como Clarín.com si el cliente tenía Clarín Digital descatalogado)
21. whatsapp ("Correcto" | "Incorrecto" | "N/A", severity: "OK" | "ADVERTENCIA" | "FALLO") (Usar "N/A" obligatoriamente cuando el canal sea "Mail")
22. intranet ("Correcto" | "Incorrecto", severity: "OK" | "ADVERTENCIA" | "FALLO")

Para TODOS los 22 criterios, devuelve SIEMPRE un objeto con:
- "status": exactamente uno de los valores permitidos arriba ("Correcto" también para advertencias menores cubiertas por flexibilidad; "N/A" solo en gestionRelacionada o whatsapp en canal Mail).
- "severity": "OK", "ADVERTENCIA" (solo ítems de calidad con desvío menor sin descuento) o "FALLO" (mandatory para críticos y fallos reales).
- "observacion": observación específica fundamentada EXCLUSIVAMENTE en los documentos adjuntos y citando evidencia textual del chat/mail (prefijar "[Advertencia - Sin descuento] " cuando severity sea "ADVERTENCIA").

====================================================
DATOS DE CABECERA DEL FORMULARIO (EXTRACCIÓN INTELIGENTE)
====================================================
Analiza la conversación y combínala con los datos pre-cargados en METADATOS INICIALES:
1. operadorAuditado: PRIORIDAD AL CHAT/MAIL REAL — si el operador se presenta por nombre (ej. "Mi nombre es Sabina Muñoz", firma de mail o prefijo "Sabina Muñoz:") emparéjalo OBLIGATORIAMENTE con el formato exacto de la lista oficial (respetando orden Apellido Nombre, ej. "Sabina Muñoz" -> "Bot - Muñoz Sabina"): ${JSON.stringify(OPERADORES_LIST)}. Solo usa METADATOS INICIALES si no surge ningún nombre en el texto.
2. fechaConversacion: Formato AAAA-MM-DD.
3. horaConversacion: Formato HH:MM (24hs).
4. linkConversacion: Extrae URL o ID si figura en el chat/PDF, sino conserva METADATOS INICIALES.
5. canalAuditado: Canal detectado base = "${effectiveCanal}". Elige exactamente uno de ${JSON.stringify(CANALES_LIST)} (si el intercambio es por correo electrónico / Mail, devuelve obligatoriamente "Mail").
6. motivoAuditoria / 7. empresaAuditora / 8. auditor: Conserva METADATOS INICIALES salvo evidencia explícita.
9. dniCliente: Extrae solo dígitos si aparece en el chat/mail/PDF, sino conserva METADATOS INICIALES.

====================================================
SALIDAS ADICIONALES OBLIGATORIAS
====================================================
1) "overallScore": número decimal entre 0.0 y 1.0 siguiendo los pesos exactos del Glosario BOT (100 pts en Calidad: Saludo 5, Resumen 5, Despedida 5, SLA 5, Predisposición 5, Manejo 2.5, Cordialidad 2.5, Ortografía 5, Incita a la baja 5, Plazos/Facturación 15, Gestión Retención 15, Gestión Resolución 15, Info Producto 5, Precio Producto 5, Sistemas 5). Las advertencias menores (severity: "ADVERTENCIA") NO descuentan puntos. Si existe cualquier Error Crítico (PEC: resolución, registroEnSistemas, gestionRelacionada o maltratoAlCliente en "Incorrecto"), overallScore debe ser 0.0.
2) "qaReport" (FORMATO DE RESPUESTA OBLIGATORIO DE 4 SECCIONES):
   - "resumenGestion": Síntesis clara de qué solicitó el cliente y qué ofreció/resolvió el asesor.
   - "auditoriaPromociones": {
       "canalBaseAplicada": "Reten OUT (WA out / CALL out)" | "RETENCIÓN WA IN" | "RETENCIÓN WA ME" | "No especificado en la documentación adjunta",
       "perfilClienteDetectado": Ej. "Clarin.com Combo 2/3 (365 Clásica)" o "Clarin.com C1 - Precio Lista",
       "promocionOfrecida": Nombre/detalle textual de lo que ofreció el asesor,
       "estadoSegunBase": "Correcta" | "Incorrecta" | "No aplica",
       "justificacion": Cita la regla, monto, plazo, carga y condición exacta de la Base de Promociones (o "No especificado en la documentación adjunta" si no figura).
     }
   - "evaluacionGlosario": {
       "erroresDetectados": lista de cada error o advertencia detectada (si no hay ninguno, un único elemento con nombreExactoError: "Sin errores", tipoImpacto: "Cumple", puntajeDescontado: "0 pts", fragmentoEvidencia: "—", justificacionGlosario: "Cumple con todas las pautas del Glosario de Calidad BOT"):
         [{ "nombreExactoError": string, "tipoImpacto": "Error Crítico (PEC)" | "Error No Crítico" | "Advertencia (Calidad)" | "Cumple", "puntajeDescontado": string (ej. "PEC (Reprueba)", "-5 pts" o "0 pts (Flexible)"), "fragmentoEvidencia": cita textual del chat, "justificacionGlosario": regla exacta del Glosario }]
       "tipoImpactoGeneral": "Error Crítico (PEC)" | "Error No Crítico" | "Advertencia (Calidad)" | "Cumple"
     }
   - "dictamenFinal": "Reprobado (PEC)" si hay cualquier Error Crítico (PEC); "Reprobado" si no hay PEC pero puntaje < 85%; "Aprobado" si no hay PEC y puntaje >= 85%.
   - "justificacionDictamen": Resumen concluyente del dictamen.
3) "coaching": { strengths: string[], weaknesses: string[], actionItems: string[], summary: string }.
4) "sentimentTimeline": entre 4 y 6 segmentos { timestamp: string (HH:MM), operatorSentiment: number (1-5), customerMood: number (1-5), shortSummary: string }.
5) "glossaryAnalysis": {
     glossaryTermsUsed: string[],
     inconsistencies: [{ term, expectedDefinitionOrPolicy, detectedUsage, inconsistencyType ("USO_INCORRECTO"|"OMISION"|"INFORMACION_ERRONEA"|"PROMO_NO_AUTORIZADA"), severity ("CRITICA"|"MODERADA"|"LEVE"), explanation }],
     summary: string
   }.
IMPORTANTE DE CONCISIÓN: Mantén cada observación y justificación clara, objetiva y concisa (máximo 1-3 oraciones por campo) para asegurar una respuesta JSON completa y bien formada. No repitas textos ni devuelvas la conversación completa en el JSON.
6) Control Crítico en Sistemas y Riesgo de Churn:
   - "tuvoCritico": "Sí" si existe al menos un Error Crítico (PEC: resolucion, registroEnSistemas, gestionRelacionada o maltratoAlCliente en "Incorrecto"); caso contrario "No".
   - "figuraEnSistemas": "Sí" (siempre debe figurar asentado/registrado en sistemas el estado crítico de la auditoría, INCLUSO cuando "tuvoCritico" sea "No"; usa "No" únicamente si la evidencia indica omisión total en sistemas).
   - "riesgoChurn": "Bajo" | "Medio" | "Alto" | "Baja Confirmada" según la probabilidad de baja o abandono del cliente detectada en la conversación.
   - "clientePerdido": true si el cliente concretó la baja / se perdió en la gestión; false si fue retenido o continúa activo.
${
  hasExternalSystems
    ? `
====================================================
CRUCE DE DATOS CON SISTEMAS EXTERNOS (BOTMAKER + 2 CRMs)
====================================================
Se adjunta contexto técnico recuperado de Botmaker y/o los CRMs. Cruza lo que el operador dijo/prometió en el chat contra lo registrado en estos sistemas:
- BOTMAKER (firstResponseSeconds > 180s = >3 min, avgResponseSeconds > 300s = >5 min, closedByInactivity): evalúa estrictamente 'sla' según el Glosario BOT.
- CRM 1 (ctrNumber, typification, openClaims, accountStatus): verifica 'registroEnSistemas', 'gestionRelacionada' y 'conocimientoSistemas.crm'.
- CRM 2 (billingCycleDay, currentMonthlyPrice, hasRejectedDebit, appliedRetentionOffer, eligibleMaxDiscount): verifica 'informacionPlazosFacturacion', 'precioDeProducto', 'gestionDeRetencion' y 'resolucion'.
- Devuelve "systemCrossCheck" detallando "sourcesAnalyzed", "summary" y "discrepancies".

DATOS DE SISTEMAS EXTERNOS:
${JSON.stringify(mergedExternalContext)}
`
    : `
- "systemCrossCheck": {
    "sourcesAnalyzed": ["${isPdf ? "PDF de Conversación" : "Texto / Captura de Chat"}", "Base Promociones 01.10.2026", "Glosario Calidad BOT"],
    "summary": "Auditoría realizada con la Base de Promociones 01.10.2026 y Glosario Oficial BOT (conectores Botmaker/CRM disponibles para cruce adicional).",
    "discrepancies": []
  }`
}

METADATOS INICIALES:
${JSON.stringify(metadata || {})}
${
  activeLearnedLessons.length > 0
    ? `
====================================================
MEMORIA DE APRENDIZAJE Y PATRONES CONSOLIDADOS (BACKUP GEMINI → MOTOR ACTIVO)
====================================================
Aplica todo lo ya estudiado y validado en auditorías previas:
${activeLearnedLessons
  .map((l, idx) => `${idx + 1}. [${l.category}] ${l.title}: ${l.detail}`)
  .join("\n")}
`
    : ""
}
${
  activeTrainingExamples.length > 0
    ? `
====================================================
CASOS REALES AUTOALIMENTADOS POR EL AUDITOR (APRENDIZAJE SUPERVISADO)
====================================================
El auditor cargó estos ejemplos reales indicando explícitamente QUÉ ESTÁ OK y QUÉ NO ESTÁ OK. Úsalos como criterio prioritario ante casos equivalentes:
${activeTrainingExamples
  .map((ex, idx) => {
    const excerpt = ex.chatTranscript.replace(/\s+/g, " ").trim().slice(0, 900);
    return (
      `${idx + 1}. [${ex.verdict} | ${ex.canalAuditado} | ${ex.category}] "${ex.title}"\n` +
      (excerpt ? `   - Extracto del chat: ${excerpt}\n` : "") +
      (ex.whatIsOk ? `   - QUÉ ESTÁ OK (Validar como Correcto): ${ex.whatIsOk}\n` : "") +
      (ex.whatIsNotOk ? `   - QUÉ NO ESTÁ OK (Penalizar / Corregir): ${ex.whatIsNotOk}` : "")
    );
  })
  .join("\n")}
`
    : ""
}
CONVERSACIÓN DE CHAT A AUDITAR:
"""
${workingChat}
"""
`;

        const COPILOT_SCHEMA_SUMMARY = `Estructura JSON exacta requerida:
{
  "operadorAuditado": string,
  "fechaConversacion": "YYYY-MM-DD",
  "horaConversacion": "HH:MM",
  "linkConversacion": string,
  "canalAuditado": string,
  "motivoAuditoria": string,
  "empresaAuditora": string,
  "auditor": string,
  "dniCliente": string,
  "tuvoCritico": "Sí" | "No",
  "figuraEnSistemas": "Sí" | "No",
  "riesgoChurn": "Bajo" | "Medio" | "Alto" | "Baja Confirmada",
  "clientePerdido": boolean,
  "errorCritico": { "resolucion": {status,observacion,severity}, "registroEnSistemas": {status,observacion,severity}, "gestionRelacionada": {status,observacion,severity} },
  "errorNoCritico": { "saludoInicial": {status,observacion,severity}, "resumen": {status,observacion,severity}, "despedida": {status,observacion,severity}, "sla": {status,observacion,severity} },
  "profesionalismo": { "predisposicion": {status,observacion,severity}, "manejoDeTransaccion": {status,observacion,severity}, "maltratoAlCliente": {status,observacion,severity}, "cordialidad": {status,observacion,severity}, "ortografia": {status,observacion,severity}, "incitaALaBaja": {status,observacion,severity} },
  "conocimientoProcesos": { "informacionPlazosFacturacion": {status,observacion,severity}, "gestionDeRetencion": {status,observacion,severity}, "gestionDeResolucion": {status,observacion,severity} },
  "conocimientoProducto": { "informacionDeProducto": {status,observacion,severity}, "precioDeProducto": {status,observacion,severity} },
  "conocimientoSistemas": { "webcall": {status,observacion,severity}, "crm": {status,observacion,severity}, "whatsapp": {status,observacion,severity}, "intranet": {status,observacion,severity} },
  "overallScore": number (0.0 a 1.0),
  "coaching": { "strengths": string[], "weaknesses": string[], "actionItems": string[], "summary": string },
  "sentimentTimeline": [{ "timestamp": "HH:MM", "operatorSentiment": 1..5, "customerMood": 1..5, "shortSummary": string }],
  "glossaryAnalysis": { "glossaryTermsUsed": string[], "inconsistencies": [{ "term": string, "expectedDefinitionOrPolicy": string, "detectedUsage": string, "inconsistencyType": string, "severity": "CRITICA"|"MODERADA"|"LEVE", "explanation": string }], "summary": string },
  "systemCrossCheck": { "sourcesAnalyzed": string[], "summary": string, "discrepancies": [{ "system": string, "criterionRelated": string, "severity": string, "finding": string, "expectedFromSystem": string, "reportedInChat": string }] },
  "qaReport": { "resumenGestion": string, "auditoriaPromociones": { "canalBaseAplicada": string, "perfilClienteDetectado": string, "promocionOfrecida": string, "estadoSegunBase": "Correcta"|"Incorrecta"|"No aplica", "justificacion": string }, "evaluacionGlosario": { "erroresDetectados": [{ "nombreExactoError": string, "tipoImpacto": string, "puntajeDescontado": string, "fragmentoEvidencia": string, "justificacionGlosario": string }], "tipoImpactoGeneral": string }, "dictamenFinal": "Aprobado"|"Reprobado"|"Reprobado (PEC)", "justificacionDictamen": string }
}`;

        const auditResponseSchema = {
          type: Type.OBJECT,
          properties: {
            operadorAuditado: { type: Type.STRING },
            fechaConversacion: { type: Type.STRING },
            horaConversacion: { type: Type.STRING },
            linkConversacion: { type: Type.STRING },
            canalAuditado: { type: Type.STRING },
            motivoAuditoria: { type: Type.STRING },
            empresaAuditora: { type: Type.STRING },
            auditor: { type: Type.STRING },
            dniCliente: { type: Type.STRING },
            tuvoCritico: { type: Type.STRING, enum: ["Sí", "No"] },
            figuraEnSistemas: { type: Type.STRING, enum: ["Sí", "No"] },
            riesgoChurn: { type: Type.STRING, enum: ["Bajo", "Medio", "Alto", "Baja Confirmada"] },
            clientePerdido: { type: Type.BOOLEAN },

                errorCritico: {
                  type: Type.OBJECT,
                  properties: {
                    resolucion: criticalCriterionSchema,
                    registroEnSistemas: criticalCriterionSchema,
                    gestionRelacionada: criticalCriterionSchema
                  },
                  required: ["resolucion", "registroEnSistemas", "gestionRelacionada"]
                },
                errorNoCritico: {
                  type: Type.OBJECT,
                  properties: {
                    saludoInicial: qualityCriterionSchema,
                    resumen: qualityCriterionSchema,
                    despedida: qualityCriterionSchema,
                    sla: qualityCriterionSchema
                  },
                  required: ["saludoInicial", "resumen", "despedida", "sla"]
                },
                profesionalismo: {
                  type: Type.OBJECT,
                  properties: {
                    predisposicion: qualityCriterionSchema,
                    manejoDeTransaccion: qualityCriterionSchema,
                    maltratoAlCliente: criticalCriterionSchema,
                    cordialidad: qualityCriterionSchema,
                    ortografia: qualityCriterionSchema,
                    incitaALaBaja: qualityCriterionSchema
                  },
                  required: [
                    "predisposicion",
                    "manejoDeTransaccion",
                    "maltratoAlCliente",
                    "cordialidad",
                    "ortografia",
                    "incitaALaBaja"
                  ]
                },
                conocimientoProcesos: {
                  type: Type.OBJECT,
                  properties: {
                    informacionPlazosFacturacion: qualityCriterionSchema,
                    gestionDeRetencion: qualityCriterionSchema,
                    gestionDeResolucion: qualityCriterionSchema
                  },
                  required: [
                    "informacionPlazosFacturacion",
                    "gestionDeRetencion",
                    "gestionDeResolucion"
                  ]
                },
                conocimientoProducto: {
                  type: Type.OBJECT,
                  properties: {
                    informacionDeProducto: qualityCriterionSchema,
                    precioDeProducto: qualityCriterionSchema
                  },
                  required: ["informacionDeProducto", "precioDeProducto"]
                },
                conocimientoSistemas: {
                  type: Type.OBJECT,
                  properties: {
                    webcall: qualityCriterionSchema,
                    crm: qualityCriterionSchema,
                    whatsapp: qualityCriterionSchema,
                    intranet: qualityCriterionSchema
                  },
                  required: ["webcall", "crm", "whatsapp", "intranet"]
                },

                overallScore: { type: Type.NUMBER },
                coaching: {
                  type: Type.OBJECT,
                  properties: {
                    strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                    weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
                    actionItems: { type: Type.ARRAY, items: { type: Type.STRING } },
                    summary: { type: Type.STRING }
                  },
                  required: ["strengths", "weaknesses", "actionItems", "summary"]
                },
                sentimentTimeline: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      timestamp: { type: Type.STRING },
                      operatorSentiment: { type: Type.INTEGER },
                      customerMood: { type: Type.INTEGER },
                      shortSummary: { type: Type.STRING }
                    },
                    required: ["timestamp", "operatorSentiment", "customerMood", "shortSummary"]
                  }
                },
                glossaryAnalysis: {
                  type: Type.OBJECT,
                  properties: {
                    glossaryTermsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
                    inconsistencies: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          term: { type: Type.STRING },
                          expectedDefinitionOrPolicy: { type: Type.STRING },
                          detectedUsage: { type: Type.STRING },
                          inconsistencyType: { type: Type.STRING },
                          severity: { type: Type.STRING },
                          explanation: { type: Type.STRING }
                        },
                        required: [
                          "term",
                          "expectedDefinitionOrPolicy",
                          "detectedUsage",
                          "inconsistencyType",
                          "severity",
                          "explanation"
                        ]
                      }
                    },
                    summary: { type: Type.STRING }
                  },
                  required: ["glossaryTermsUsed", "inconsistencies", "summary"]
                },
                systemCrossCheck: {
                  type: Type.OBJECT,
                  properties: {
                    sourcesAnalyzed: { type: Type.ARRAY, items: { type: Type.STRING } },
                    summary: { type: Type.STRING },
                    discrepancies: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          system: { type: Type.STRING },
                          criterionRelated: { type: Type.STRING },
                          severity: { type: Type.STRING },
                          finding: { type: Type.STRING },
                          expectedFromSystem: { type: Type.STRING },
                          reportedInChat: { type: Type.STRING }
                        }
                      }
                    }
                  }
                },
                qaReport: {
                  type: Type.OBJECT,
                  properties: {
                    resumenGestion: { type: Type.STRING },
                    auditoriaPromociones: {
                      type: Type.OBJECT,
                      properties: {
                        canalBaseAplicada: { type: Type.STRING },
                        perfilClienteDetectado: { type: Type.STRING },
                        promocionOfrecida: { type: Type.STRING },
                        estadoSegunBase: { type: Type.STRING },
                        justificacion: { type: Type.STRING }
                      },
                      required: [
                        "canalBaseAplicada",
                        "perfilClienteDetectado",
                        "promocionOfrecida",
                        "estadoSegunBase",
                        "justificacion"
                      ]
                    },
                    evaluacionGlosario: {
                      type: Type.OBJECT,
                      properties: {
                        erroresDetectados: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              nombreExactoError: { type: Type.STRING },
                              tipoImpacto: { type: Type.STRING },
                              puntajeDescontado: { type: Type.STRING },
                              fragmentoEvidencia: { type: Type.STRING },
                              justificacionGlosario: { type: Type.STRING }
                            },
                            required: [
                              "nombreExactoError",
                              "tipoImpacto",
                              "fragmentoEvidencia",
                              "justificacionGlosario"
                            ]
                          }
                        },
                        tipoImpactoGeneral: { type: Type.STRING }
                      },
                      required: ["erroresDetectados", "tipoImpactoGeneral"]
                    },
                    dictamenFinal: { type: Type.STRING },
                    justificacionDictamen: { type: Type.STRING }
                  },
                  required: [
                    "resumenGestion",
                    "auditoriaPromociones",
                    "evaluacionGlosario",
                    "dictamenFinal",
                    "justificacionDictamen"
                  ]
                }
              }
        };

        const parseModelJson = (raw: string): any => {
          const trimmed = raw
            .trim()
            .replace(/^```(?:json)?\s*/i, "")
            .replace(/\s*```$/i, "")
            .trim();
          try {
            return JSON.parse(trimmed);
          } catch {
            const firstBrace = trimmed.indexOf("{");
            const lastBrace = trimmed.lastIndexOf("}");
            if (firstBrace !== -1 && lastBrace > firstBrace) {
              return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
            }
            throw new Error("Respuesta JSON malformada del modelo.");
          }
        };

        let auditResponse: any = null;
        let lastParseError: any = null;
        let resolvedProviderUsed: LlmProviderId =
          preferredProvider === "copilot" ? "copilot" : "gemini";
        let auditUsage: AiUsageCostRecord | null = null;
        const elapsedBeforeAudit = Date.now() - pipelineStart;
        const totalAuditBudgetMs = options.isAsyncJob
          ? 80000
          : Math.max(20000, 52000 - elapsedBeforeAudit);

        for (let parseAttempt = 0; parseAttempt < 2; parseAttempt++) {
          let rawText = "";
          try {
            const providerResp = await generateAuditJsonWithProvider({
              preferredProvider:
                preferredProvider === "copilot" || preferredProvider === "gemini"
                  ? preferredProvider
                  : undefined,
              fallbackToGemini:
                typeof fallbackToGemini === "boolean" ? fallbackToGemini : true,
              prompt,
              schemaSummary: COPILOT_SCHEMA_SUMMARY,
              geminiSchema: auditResponseSchema,
              ThinkingLevelEnum: ThinkingLevel,
              isAsyncJob: options.isAsyncJob,
              totalBudgetMs: totalAuditBudgetMs,
              onStage: options.onStage
            });

            rawText = providerResp.rawText;
            resolvedProviderUsed = providerResp.providerUsed;
            auditUsage = providerResp.usage;
          } catch (apiErr: any) {
            lastParseError = apiErr;
            break;
          }

          try {
            if (!rawText.trim()) {
              throw new Error("Respuesta vacía del modelo de IA.");
            }

            const parsed = parseModelJson(rawText);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              throw new Error("La respuesta del modelo no tiene el formato JSON esperado.");
            }
            auditResponse = parsed;
            break;
          } catch (parseErr: any) {
            lastParseError = parseErr;
            console.warn(`Audit JSON parse retry (${parseAttempt + 1}/2):`, parseErr?.message || parseErr);
          }
        }

        if (!auditResponse || typeof auditResponse !== "object") {
          throw lastParseError || new Error("No se pudo obtener una respuesta JSON válida del modelo.");
        }

        auditResponse.llmProviderUsed = resolvedProviderUsed;
        if (auditUsage) {
          recordDailyAiSpend(auditUsage);
          const combinedUsage: AiUsageCostRecord = {
            provider: resolvedProviderUsed,
            model: auditUsage.model,
            inputTokens: auditUsage.inputTokens + (ocrUsage?.inputTokens || 0),
            outputTokens: auditUsage.outputTokens + (ocrUsage?.outputTokens || 0),
            estimatedCostUsd: Number(
              (auditUsage.estimatedCostUsd + (ocrUsage?.estimatedCostUsd || 0)).toFixed(6)
            )
          };
          auditResponse.aiUsage = combinedUsage;
        }

        if (Array.isArray(auditResponse.sentimentTimeline)) {
          auditResponse.sentimentTimeline = auditResponse.sentimentTimeline
            .filter(
              (seg: any) =>
                seg &&
                typeof seg.operatorSentiment === "number" &&
                typeof seg.customerMood === "number"
            )
            .map((seg: any) => ({
              timestamp: String(seg.timestamp || "00:00").slice(0, 8),
              operatorSentiment: Math.max(1, Math.min(5, Math.round(seg.operatorSentiment))),
              customerMood: Math.max(1, Math.min(5, Math.round(seg.customerMood))),
              shortSummary: String(seg.shortSummary || "")
            }));
        }

        const detectedFromTranscript = detectOperatorFromTranscript(workingChat);
        const resolvedOperatorLabel =
          detectedFromTranscript ||
          (auditResponse.operadorAuditado && String(auditResponse.operadorAuditado).trim()) ||
          (metadata?.operadorAuditado && String(metadata.operadorAuditado).trim()) ||
          "Operador";
        auditResponse.operadorAuditado = resolvedOperatorLabel;
        auditResponse.transcribedText = formatNormalizedTranscript(
          workingChat,
          resolvedOperatorLabel
        );

        // Normalize canalAuditado, header fields, and all 6 evaluation blocks + qaReport before scoring
        const resolvedCanal =
          effectiveCanal === "Mail"
            ? "Mail"
            : CANALES_LIST.includes(normalizeCanalAuditado(auditResponse.canalAuditado))
              ? normalizeCanalAuditado(auditResponse.canalAuditado)
              : effectiveCanal;
        auditResponse.canalAuditado = resolvedCanal;
        auditResponse.fechaConversacion =
          String(auditResponse.fechaConversacion || metadata?.fechaConversacion || "").trim() ||
          new Date().toISOString().split("T")[0];
        auditResponse.horaConversacion =
          String(auditResponse.horaConversacion || metadata?.horaConversacion || "").trim() ||
          "10:00";
        auditResponse.linkConversacion = String(
          auditResponse.linkConversacion ?? metadata?.linkConversacion ?? ""
        );
        auditResponse.motivoAuditoria = String(
          auditResponse.motivoAuditoria || metadata?.motivoAuditoria || "Muestra calidad"
        );
        auditResponse.empresaAuditora = String(
          auditResponse.empresaAuditora || metadata?.empresaAuditora || "Agea"
        );
        auditResponse.auditor = String(
          auditResponse.auditor || metadata?.auditor || "Calidad Agea"
        );
        auditResponse.dniCliente = String(
          auditResponse.dniCliente || metadata?.dniCliente || ""
        ).replace(/\D/g, "");

        const normCrit = (item: any, allowNA = false) => ({
          status:
            item?.status === "Incorrecto"
              ? "Incorrecto"
              : allowNA && item?.status === "N/A"
                ? "N/A"
                : "Correcto",
          observacion: String(item?.observacion || item?.observations || ""),
          severity: item?.severity === "FALLO" ? "FALLO" : "OK"
        });
        const normQual = (item: any, allowNA = false) => ({
          status:
            item?.status === "Incorrecto"
              ? "Incorrecto"
              : allowNA && item?.status === "N/A"
                ? "N/A"
                : "Correcto",
          observacion: String(item?.observacion || item?.observations || ""),
          severity:
            item?.severity === "ADVERTENCIA" || item?.severity === "FALLO"
              ? item.severity
              : "OK"
        });
        const validSla = [
          "Correcto",
          "Tiempo primer respuesta (incorrecta)",
          "Tiempo promedio de respuesta (incorrecta)",
          "Tiempo de cierre por inactividad la sesión (incorrecta)"
        ];
        const rawSla = auditResponse.errorNoCritico?.sla;
        const normSla = {
          status: validSla.includes(rawSla?.status) ? rawSla.status : "Correcto",
          observacion: String(rawSla?.observacion || rawSla?.observations || ""),
          severity:
            rawSla?.severity === "ADVERTENCIA" || rawSla?.severity === "FALLO"
              ? rawSla.severity
              : "OK"
        };

        auditResponse.errorCritico = {
          resolucion: normCrit(auditResponse.errorCritico?.resolucion),
          registroEnSistemas: normCrit(auditResponse.errorCritico?.registroEnSistemas),
          gestionRelacionada: normCrit(auditResponse.errorCritico?.gestionRelacionada, true)
        };
        auditResponse.errorNoCritico = {
          saludoInicial: normQual(auditResponse.errorNoCritico?.saludoInicial),
          resumen: normQual(auditResponse.errorNoCritico?.resumen),
          despedida: normQual(auditResponse.errorNoCritico?.despedida),
          sla: normSla
        };
        auditResponse.profesionalismo = {
          predisposicion: normQual(auditResponse.profesionalismo?.predisposicion),
          manejoDeTransaccion: normQual(auditResponse.profesionalismo?.manejoDeTransaccion),
          maltratoAlCliente: normCrit(auditResponse.profesionalismo?.maltratoAlCliente),
          cordialidad: normQual(auditResponse.profesionalismo?.cordialidad),
          ortografia: normQual(auditResponse.profesionalismo?.ortografia),
          incitaALaBaja: normQual(auditResponse.profesionalismo?.incitaALaBaja)
        };
        auditResponse.conocimientoProcesos = {
          informacionPlazosFacturacion: normQual(
            auditResponse.conocimientoProcesos?.informacionPlazosFacturacion
          ),
          gestionDeRetencion: normQual(auditResponse.conocimientoProcesos?.gestionDeRetencion),
          gestionDeResolucion: normQual(auditResponse.conocimientoProcesos?.gestionDeResolucion)
        };
        auditResponse.conocimientoProducto = {
          informacionDeProducto: normQual(auditResponse.conocimientoProducto?.informacionDeProducto),
          precioDeProducto: normQual(auditResponse.conocimientoProducto?.precioDeProducto)
        };
        auditResponse.conocimientoSistemas = {
          webcall: normQual(auditResponse.conocimientoSistemas?.webcall),
          crm: normQual(auditResponse.conocimientoSistemas?.crm),
          whatsapp:
            resolvedCanal === "Mail"
              ? {
                  status: "N/A",
                  observacion:
                    auditResponse.conocimientoSistemas?.whatsapp?.observacion ||
                    "No aplica por tratarse de una gestión por canal Mail.",
                  severity: "OK"
                }
              : normQual(auditResponse.conocimientoSistemas?.whatsapp, true),
          intranet: normQual(auditResponse.conocimientoSistemas?.intranet)
        };

        if (!auditResponse.qaReport || typeof auditResponse.qaReport !== "object") {
          auditResponse.qaReport = {
            resumenGestion: auditResponse.coaching?.summary || "Auditoría procesada correctamente.",
            auditoriaPromociones: {
              canalBaseAplicada: resolvedCanal,
              perfilClienteDetectado: "No especificado",
              promocionOfrecida: "No especificada",
              estadoSegunBase: "No aplica",
              justificacion: "Evaluación registrada según Base de Promociones 01.10.2026."
            },
            evaluacionGlosario: {
              erroresDetectados: [],
              tipoImpactoGeneral: "Cumple"
            },
            dictamenFinal: "Aprobado",
            justificacionDictamen: "Dictamen calculado según criterios del Glosario BOT."
          };
        } else if (!auditResponse.qaReport.evaluacionGlosario) {
          auditResponse.qaReport.evaluacionGlosario = {
            erroresDetectados: [],
            tipoImpactoGeneral: "Cumple"
          };
        }

        const { hasCriticalError: hasPecFromModel } = applyQualityFlexibilityAndScoring(
          auditResponse,
          resolvedRigidity
        );

        auditResponse.tuvoCritico = hasPecFromModel ? "Sí" : "No";
        auditResponse.figuraEnSistemas =
          auditResponse.figuraEnSistemas === "No" && hasPecFromModel ? "No" : "Sí";
        if (
          !["Bajo", "Medio", "Alto", "Baja Confirmada"].includes(
            auditResponse.riesgoChurn
          )
        ) {
          auditResponse.riesgoChurn = hasPecFromModel ? "Alto" : "Bajo";
        }
        auditResponse.clientePerdido =
          typeof auditResponse.clientePerdido === "boolean"
            ? auditResponse.clientePerdido
            : auditResponse.riesgoChurn === "Baja Confirmada";

        return auditResponse;
    };

    // Instant async job enqueue: returns jobId in <50ms so Cloud Run proxy never times out mid-audit
    app.post("/api/audit/start", (req, res) => {
      pruneExpiredJobs();
      const body = req.body || {};
      const hasInput = Boolean(
        (body.chatTranscript && String(body.chatTranscript).trim()) ||
          body.documentData ||
          body.imageData ||
          body.externalContext?.botmaker?.transcript ||
          (body.autoFetchIntegrations && (body.metadata?.dniCliente || body.metadata?.linkConversacion))
      );

      if (!hasInput) {
        return res.status(400).json({
          error: "Se requiere el texto del chat, un archivo PDF/imagen de la conversación o datos de Botmaker."
        });
      }

      const id = randomUUID();
      const now = Date.now();
      const job: AuditJobRecord = {
        id,
        status: "processing",
        stage: "Iniciando auditoría con IA...",
        createdAt: now,
        updatedAt: now
      };
      auditJobs.set(id, job);

      void (async () => {
        try {
          const result = await executeAuditPipeline(body, {
            isAsyncJob: true,
            onStage: (stage) => {
              const current = auditJobs.get(id);
              if (current && current.status === "processing") {
                current.stage = stage;
                current.updatedAt = Date.now();
              }
            }
          });
          auditJobs.set(id, {
            ...job,
            status: "completed",
            stage: "Auditoría completada",
            updatedAt: Date.now(),
            result
          });
        } catch (error: any) {
          const mapped = mapAuditExceptionToHttp(error);
          if (mapped.statusCode >= 500 && mapped.statusCode !== 503 && mapped.statusCode !== 504) {
            console.error("Audit job error:", error?.message || error);
          } else {
            console.log(`Audit job finished with HTTP ${mapped.statusCode}: ${mapped.message}`);
          }
          auditJobs.set(id, {
            ...job,
            status: "failed",
            stage: "Error en auditoría",
            updatedAt: Date.now(),
            error: mapped.message,
            errorStatus: mapped.statusCode
          });
        }
      })();

      return res.status(202).json({
        jobId: id,
        status: job.status,
        stage: job.stage
      });
    });

    app.get("/api/audit/status/:jobId", (req, res) => {
      pruneExpiredJobs();
      const job = auditJobs.get(req.params.jobId);
      if (!job) {
        return res.status(404).json({
          error: "La sesión de auditoría expiró o no existe. Intentá nuevamente."
        });
      }
      return res.json({
        jobId: job.id,
        status: job.status,
        stage: job.stage,
        result: job.status === "completed" ? job.result : undefined,
        error: job.status === "failed" ? job.error : undefined,
        errorStatus: job.status === "failed" ? job.errorStatus : undefined
      });
    });

    app.post("/api/audit", async (req, res) => {
      try {
        const auditResponse = await executeAuditPipeline(req.body, { isAsyncJob: false });
        res.json(auditResponse);
      } catch (error: any) {
        const mapped = mapAuditExceptionToHttp(error);
        if (mapped.statusCode >= 500 && mapped.statusCode !== 503 && mapped.statusCode !== 504) {
          console.error("Audit error:", error?.message || error);
        } else {
          console.log(`Audit completed with HTTP ${mapped.statusCode}: ${mapped.message}`);
        }
        if (!res.headersSent) {
          res.status(mapped.statusCode).json({ error: mapped.message });
        }
      }
    });

    // =========================================================================
    // AUTONOMOUS DAILY RANDOM AUDIT ENGINE (Botmaker + CRMs + Copilot / Gemini)
    // =========================================================================
    const autonomousState: {
      config: AutonomousConfig;
      customGlossaryText: string;
      customPromosText: string;
      keywordRules: any;
      learnedLessons: LearnedInsightEntry[];
      trainingExamples: TrainingChatExample[];
      runs: AutonomousRunRecord[];
      auditedSessionIdsToday: Set<string>;
      lastRunDate: string;
      isRunning: boolean;
      progress: AutonomousBatchProgress | null;
      lastRunError: string | null;
      schedulerTimer: NodeJS.Timeout | null;
    } = {
      config: { ...DEFAULT_AUTONOMOUS_CONFIG },
      customGlossaryText: OFFICIAL_GLOSSARY_BOT,
      customPromosText: OFFICIAL_RETENTION_PROMOS,
      keywordRules: null,
      learnedLessons: [],
      trainingExamples: await readServerTrainingExamples(),
      runs: [],
      auditedSessionIdsToday: new Set<string>(),
      lastRunDate: new Date().toISOString().split("T")[0],
      isRunning: false,
      progress: null,
      lastRunError: null,
      schedulerTimer: null
    };

    const getAutonomousBudgetSnapshot = (): DailyBudgetStatus => {
      ensureDailySpendToday();
      const maxBudget = Math.max(0.05, autonomousState.config.maxDailyBudgetUsd || 5);
      const spent = Number(dailyAiSpendState.spentUsd.toFixed(4));
      const usagePct = Number(((spent / maxBudget) * 100).toFixed(1));
      const remainingUsd = Number(Math.max(0, maxBudget - spent).toFixed(4));
      return {
        date: dailyAiSpendState.date,
        maxDailyBudgetUsd: maxBudget,
        estimatedDailySpendUsd: spent,
        usagePct,
        remainingUsd,
        auditsCountToday: dailyAiSpendState.auditsCount,
        totalInputTokensToday: dailyAiSpendState.inputTokens,
        totalOutputTokensToday: dailyAiSpendState.outputTokens,
        alertThresholdPct: 80,
        isWarning80Pct: usagePct >= 80,
        isExceeded100Pct: usagePct >= 100
      };
    };

    const applyAutonomousPayloadSettings = (body: any) => {
      if (!body || typeof body !== "object") return;
      if (body.config) {
        autonomousState.config = sanitizeAutonomousConfig(body.config, autonomousState.config);
      } else if (
        body.enabled !== undefined ||
        body.provider !== undefined ||
        body.samplingMode !== undefined ||
        body.maxDailyBudgetUsd !== undefined
      ) {
        autonomousState.config = sanitizeAutonomousConfig(body, autonomousState.config);
      }
      if (typeof body.customGlossaryText === "string" && body.customGlossaryText.trim()) {
        autonomousState.customGlossaryText = body.customGlossaryText;
      }
      if (typeof body.customPromosText === "string" && body.customPromosText.trim()) {
        autonomousState.customPromosText = body.customPromosText;
      }
      if (body.keywordRules && typeof body.keywordRules === "object") {
        autonomousState.keywordRules = body.keywordRules;
      }
      if (Array.isArray(body.learnedLessons)) {
        autonomousState.learnedLessons = body.learnedLessons.slice(0, 30);
      }
      if (Array.isArray(body.trainingExamples)) {
        autonomousState.trainingExamples = body.trainingExamples
          .map(sanitizeTrainingExample)
          .filter((x: TrainingChatExample | null): x is TrainingChatExample => Boolean(x))
          .slice(0, 60);
      }
    };

    const runAutonomousAuditBatch = async (params: {
      trigger: "manual" | "scheduled";
      candidatesOverride?: DailyCandidateSession[];
      totalVolumeOverride?: number;
      targetDate?: string;
      forceReaudit?: boolean;
    }): Promise<AutonomousRunRecord> => {
      if (autonomousState.isRunning) {
        const busyErr: any = new Error("Ya existe un lote autónomo en ejecución.");
        busyErr.status = 409;
        throw busyErr;
      }

      autonomousState.isRunning = true;
      autonomousState.lastRunError = null;
      const runId = `AUTO-${randomUUID().slice(0, 8).toUpperCase()}`;
      const startedAt = new Date().toISOString();
      const targetDate = params.targetDate || new Date().toISOString().split("T")[0];

      if (targetDate !== autonomousState.lastRunDate) {
        autonomousState.auditedSessionIdsToday.clear();
        autonomousState.lastRunDate = targetDate;
      }

      autonomousState.progress = {
        runId,
        startedAt,
        trigger: params.trigger,
        processedCount: 0,
        totalToProcess: 0
      };

      try {
        let candidates: DailyCandidateSession[] = [];
        let totalDailyPool = 0;
        let sourceNote = "";

        if (Array.isArray(params.candidatesOverride) && params.candidatesOverride.length > 0) {
          candidates = params.candidatesOverride
            .filter((c) => c && typeof c.chatTranscript === "string" && c.chatTranscript.trim())
            .map((c, idx) => {
              const rawTranscript = String(c.chatTranscript);
              const detectedCh = detectChannelFromTranscript(rawTranscript);
              const normalizedCh = c.canalAuditado
                ? normalizeCanalAuditado(String(c.canalAuditado))
                : detectedCh || "WhatsApp IN";
              return {
                sessionId: String(c.sessionId || `BATCH-${idx + 1}`),
                canalAuditado: detectedCh === "Mail" ? "Mail" : normalizedCh,
                operadorAuditado: String(c.operadorAuditado || "Bot - Sin asignar"),
                fechaConversacion: String(c.fechaConversacion || targetDate),
                horaConversacion: String(c.horaConversacion || "10:00"),
                linkConversacion: String(c.linkConversacion || ""),
                dniCliente: String(c.dniCliente || ""),
                chatTranscript: rawTranscript,
                externalContext: c.externalContext
              };
            });
          totalDailyPool =
            typeof params.totalVolumeOverride === "number" && params.totalVolumeOverride > 0
              ? Math.max(candidates.length, Math.round(params.totalVolumeOverride))
              : Math.max(candidates.length, autonomousState.config.estimatedDailyVolume);
          sourceNote = `Lote cargado (${candidates.length} interacciones elegibles sobre volumen diario ${totalDailyPool}).`;
        } else {
          const fetched = await fetchDailyBotmakerCandidates({ targetDate, limit: 150 });
          candidates = fetched.candidates;
          totalDailyPool =
            typeof params.totalVolumeOverride === "number" && params.totalVolumeOverride > 0
              ? params.totalVolumeOverride
              : fetched.totalDailyVolume || candidates.length;
          sourceNote = fetched.message;
        }

        const eligibleCandidates = params.forceReaudit
          ? candidates
          : candidates.filter((c) => !autonomousState.auditedSessionIdsToday.has(c.sessionId));

        if (!params.forceReaudit && candidates.length > 0 && eligibleCandidates.length === 0) {
          sourceNote = `Todos los ${candidates.length} casos del lote ya fueron auditados hoy (${autonomousState.auditedSessionIdsToday.size} en cola). Activá "Incluir ya auditados hoy" o reiniciá la cola para volver a probarlos.`;
        }

        const calculatedDailyQuota = calculateDailySampleQuota(
          totalDailyPool || eligibleCandidates.length,
          autonomousState.config
        );
        const sampled = selectRandomSample(
          eligibleCandidates,
          calculatedDailyQuota,
          autonomousState.config.stratifiedByOperator
        );

        autonomousState.progress = {
          runId,
          startedAt,
          trigger: params.trigger,
          processedCount: 0,
          totalToProcess: sampled.length
        };

        const items: AutonomousBatchItem[] = [];
        let auditedCount = 0;
        let failedCount = 0;
        let pausedByBudget = false;
        let lastUsedProvider: LlmProviderId = autonomousState.config.provider;

        for (const cand of sampled) {
          const preBudget = getAutonomousBudgetSnapshot();
          if (preBudget.isExceeded100Pct) {
            pausedByBudget = true;
            sourceNote += ` Pausado automáticamente por límite de presupuesto diario (${preBudget.usagePct}% de $${preBudget.maxDailyBudgetUsd.toFixed(2)} USD).`;
            break;
          }

          autonomousState.progress = {
            runId,
            startedAt,
            trigger: params.trigger,
            processedCount: items.length,
            totalToProcess: sampled.length,
            currentSessionId: cand.sessionId
          };

          try {
            const auditResult = await executeAuditPipeline(
              {
                chatTranscript: cand.chatTranscript,
                metadata: {
                  operadorAuditado: cand.operadorAuditado,
                  fechaConversacion: cand.fechaConversacion,
                  horaConversacion: cand.horaConversacion,
                  linkConversacion: cand.linkConversacion,
                  canalAuditado: cand.canalAuditado,
                  motivoAuditoria: "Muestra aleatoria autónoma",
                  empresaAuditora: "Agea",
                  auditor: "AuditIA Autónomo",
                  dniCliente: cand.dniCliente
                },
                customGlossaryText: autonomousState.customGlossaryText,
                customPromosText: autonomousState.customPromosText,
                keywordRules: autonomousState.keywordRules,
                externalContext: cand.externalContext,
                autoFetchIntegrations: true,
                preferredProvider: autonomousState.config.provider,
                fallbackToGemini: autonomousState.config.fallbackToGemini,
                learnedLessons: autonomousState.config.injectLearnedBackup
                  ? autonomousState.learnedLessons
                  : [],
                trainingExamples: autonomousState.config.injectLearnedBackup
                  ? autonomousState.trainingExamples
                  : []
              },
              { isAsyncJob: true }
            );

            auditResult.autonomousBatchId = runId;
            auditResult.sourceType = "TEXT";
            lastUsedProvider = auditResult.llmProviderUsed || autonomousState.config.provider;

            autonomousState.auditedSessionIdsToday.add(cand.sessionId);
            auditedCount++;
            items.push({
              sessionId: cand.sessionId,
              operadorAuditado: auditResult.operadorAuditado || cand.operadorAuditado,
              canalAuditado: auditResult.canalAuditado || cand.canalAuditado,
              status: "audited",
              overallScore: auditResult.overallScore,
              dictamen: auditResult.qaReport?.dictamenFinal || "Aprobado",
              providerUsed: lastUsedProvider,
              audit: auditResult
            });
          } catch (itemErr: any) {
            failedCount++;
            items.push({
              sessionId: cand.sessionId,
              operadorAuditado: cand.operadorAuditado,
              canalAuditado: cand.canalAuditado,
              status: "failed",
              error: itemErr?.message || "Error al auditar sesión en lote autónomo."
            });
          }

          autonomousState.progress = {
            runId,
            startedAt,
            trigger: params.trigger,
            processedCount: items.length,
            totalToProcess: sampled.length,
            currentSessionId: cand.sessionId
          };
        }

        const record: AutonomousRunRecord = {
          runId,
          startedAt,
          finishedAt: new Date().toISOString(),
          trigger: params.trigger,
          providerUsed: lastUsedProvider,
          totalDailyPool,
          calculatedDailyQuota,
          sampledCount: sampled.length,
          auditedCount,
          failedCount,
          items,
          sourceNote,
          budgetStatus: getAutonomousBudgetSnapshot(),
          pausedByBudget
        };

        autonomousState.runs = [record, ...autonomousState.runs].slice(0, 15);
        return record;
      } catch (batchErr: any) {
        autonomousState.lastRunError =
          batchErr?.message || "Error inesperado al ejecutar el lote autónomo.";
        throw batchErr;
      } finally {
        autonomousState.isRunning = false;
        autonomousState.progress = null;
      }
    };

    const syncAutonomousScheduler = () => {
      if (autonomousState.schedulerTimer) {
        clearInterval(autonomousState.schedulerTimer);
        autonomousState.schedulerTimer = null;
      }
      if (!autonomousState.config.enabled) return;

      const intervalMs = Math.max(5, autonomousState.config.intervalMinutes) * 60 * 1000;
      autonomousState.schedulerTimer = setInterval(() => {
        if (!autonomousState.isRunning) {
          void runAutonomousAuditBatch({ trigger: "scheduled" }).catch((err) => {
            console.warn("Scheduled autonomous audit skipped:", err?.message || err);
          });
        }
      }, intervalMs);
      autonomousState.schedulerTimer.unref?.();
    };

    if (autonomousState.config.enabled) {
      syncAutonomousScheduler();
    }

    app.get("/api/autonomous/status", (_req, res) => {
      res.json({
        config: autonomousState.config,
        isRunning: autonomousState.isRunning,
        progress: autonomousState.progress,
        lastRunError: autonomousState.lastRunError,
        auditedTodayCount: autonomousState.auditedSessionIdsToday.size,
        estimatedDailyQuota: calculateDailySampleQuota(
          autonomousState.config.estimatedDailyVolume,
          autonomousState.config
        ),
        budgetStatus: getAutonomousBudgetSnapshot(),
        runs: autonomousState.runs
      });
    });

    app.get("/api/budget/status", (_req, res) => {
      res.json(getAutonomousBudgetSnapshot());
    });

    app.post("/api/autonomous/configure", (req, res) => {
      applyAutonomousPayloadSettings(req.body);
      syncAutonomousScheduler();
      return res.json({
        ok: true,
        config: autonomousState.config,
        estimatedDailyQuota: calculateDailySampleQuota(
          autonomousState.config.estimatedDailyVolume,
          autonomousState.config
        ),
        budgetStatus: getAutonomousBudgetSnapshot()
      });
    });

    app.post("/api/autonomous/reset-today", (_req, res) => {
      autonomousState.auditedSessionIdsToday.clear();
      autonomousState.lastRunDate = new Date().toISOString().split("T")[0];
      return res.json({
        ok: true,
        auditedTodayCount: 0
      });
    });

    app.post("/api/autonomous/start", (req, res) => {
      if (autonomousState.isRunning) {
        return res.status(409).json({
          error: "Ya existe un lote autónomo en ejecución.",
          progress: autonomousState.progress
        });
      }
      const body = req.body || {};
      applyAutonomousPayloadSettings(body);
      syncAutonomousScheduler();

      const preBudget = getAutonomousBudgetSnapshot();
      if (preBudget.isExceeded100Pct) {
        return res.status(429).json({
          error: `Presupuesto diario de IA alcanzado (${preBudget.usagePct}% de $${preBudget.maxDailyBudgetUsd.toFixed(2)} USD). Ampliá el límite diario antes de ejecutar un nuevo lote.`,
          budgetStatus: preBudget
        });
      }

      void runAutonomousAuditBatch({
        trigger: "manual",
        candidatesOverride: Array.isArray(body.candidates) ? body.candidates : undefined,
        totalVolumeOverride:
          typeof body.totalVolume === "number" ? body.totalVolume : undefined,
        targetDate: typeof body.targetDate === "string" ? body.targetDate : undefined,
        forceReaudit: Boolean(body.forceReaudit)
      }).catch((err) => {
        console.warn("Async autonomous batch error:", err?.message || err);
      });

      return res.status(202).json({
        accepted: true,
        isRunning: true,
        progress: autonomousState.progress
      });
    });

    app.post("/api/autonomous/run", async (req, res) => {
      try {
        const body = req.body || {};
        applyAutonomousPayloadSettings(body);

        const record = await runAutonomousAuditBatch({
          trigger: "manual",
          candidatesOverride: Array.isArray(body.candidates) ? body.candidates : undefined,
          totalVolumeOverride:
            typeof body.totalVolume === "number" ? body.totalVolume : undefined,
          targetDate: typeof body.targetDate === "string" ? body.targetDate : undefined,
          forceReaudit: Boolean(body.forceReaudit)
        });
        return res.json(record);
      } catch (err: any) {
        const status = Number(err?.status) || 500;
        return res.status(status).json({
          error: err?.message || "Error al ejecutar el muestreo autónomo diario."
        });
      }
    });

    // =========================================================================
    // PROTECTED POSTGRESQL PERSISTENCE API (/api/db/*) - Firebase Auth Required
    // =========================================================================
    app.post("/api/db/bootstrap", requireAuth, async (req: AuthRequest, res) => {
      try {
        const userId = req.dbUser!.id;
        const body = req.body || {};
        const today = new Date().toISOString().split("T")[0];

        const [
          existingAudits,
          existingTraining,
          existingSettings,
          existingChurn,
          existingBackup,
          existingRuns,
          existingSpend
        ] = await Promise.all([
          listAuditsForUser(userId),
          listTrainingExamplesForUser(userId),
          getWorkspaceSettingsForUser(userId),
          getMonthlyChurnOverridesForUser(userId),
          getLatestKnowledgeBackupForUser(userId),
          listAutonomousRunsForUser(userId),
          getDailyAiSpendForUser(userId, today)
        ]);

        // Merge non-seed local audits into PostgreSQL if missing
        let finalAudits = existingAudits;
        const clientAudits: StoredAuditSummary[] = Array.isArray(body.audits)
          ? body.audits.filter(
              (a: any) =>
                a &&
                typeof a === "object" &&
                typeof a.id === "string" &&
                !a.id.startsWith("seed-") &&
                typeof a.operadorAuditado === "string"
            )
          : [];
        if (clientAudits.length > 0) {
          const dbAuditIds = new Set(existingAudits.map((a) => a.id));
          const missingLocal = clientAudits.filter((a) => !dbAuditIds.has(a.id));
          if (missingLocal.length > 0) {
            await bulkUpsertAuditsForUser(userId, missingLocal);
            finalAudits = await listAuditsForUser(userId);
          }
        }

        // Merge training examples cleanly
        let finalTraining = existingTraining;
        const clientTraining = Array.isArray(body.trainingExamples)
          ? body.trainingExamples
              .map(sanitizeTrainingExample)
              .filter((x: TrainingChatExample | null): x is TrainingChatExample => Boolean(x))
          : [];
        if (clientTraining.length > 0) {
          const existingIds = new Set(existingTraining.map((x) => x.id));
          const hasNew = clientTraining.some((x) => !existingIds.has(x.id));
          if (hasNew) {
            const merged = mergeTrainingExamples(existingTraining, clientTraining);
            finalTraining = await replaceTrainingExamplesForUser(userId, merged);
          }
        }

        // Seed workspace settings only if user has no saved settings yet
        let finalSettings = existingSettings;
        if (!finalSettings && body.settings && typeof body.settings === "object") {
          const s = body.settings;
          finalSettings = await upsertWorkspaceSettingsForUser(userId, {
            glossaryText:
              typeof s.glossaryText === "string" && s.glossaryText.trim()
                ? s.glossaryText
                : OFFICIAL_GLOSSARY_BOT,
            promosText:
              typeof s.promosText === "string" && s.promosText.trim()
                ? s.promosText
                : OFFICIAL_RETENTION_PROMOS,
            keywordRigidity: sanitizeKeywordRigidityConfig(s.keywordRigidity),
            llmProvider: s.llmProvider === "copilot" ? "copilot" : "gemini",
            fallbackToGemini: s.fallbackToGemini !== false,
            injectLearnedBackup: s.injectLearnedBackup !== false,
            maxDailyBudgetUsd: Number(s.maxDailyBudgetUsd) || 5,
            autonomousConfig: s.autonomousConfig
              ? sanitizeAutonomousConfig(s.autonomousConfig, autonomousState.config)
              : null
          });
        }

        // Sync saved settings back into active autonomous state
        if (finalSettings) {
          if (finalSettings.glossaryText.trim()) {
            autonomousState.customGlossaryText = finalSettings.glossaryText;
          }
          if (finalSettings.promosText.trim()) {
            autonomousState.customPromosText = finalSettings.promosText;
          }
          if (finalSettings.keywordRigidity) {
            autonomousState.keywordRules = finalSettings.keywordRigidity;
          }
          if (finalSettings.autonomousConfig) {
            autonomousState.config = sanitizeAutonomousConfig(
              finalSettings.autonomousConfig,
              autonomousState.config
            );
            syncAutonomousScheduler();
          }
        }
        if (finalTraining.length > 0) {
          autonomousState.trainingExamples = finalTraining;
        }

        // Merge monthly churn overrides if not already in PostgreSQL
        let finalChurn = existingChurn;
        if (body.churnOverrides && typeof body.churnOverrides === "object") {
          let changed = false;
          for (const [monthKey, val] of Object.entries(body.churnOverrides)) {
            if (!/^\d{4}-\d{2}$/.test(monthKey) || existingChurn[monthKey]) continue;
            const ov = val as any;
            if (ov && typeof ov === "object") {
              await upsertMonthlyChurnOverrideForUser(
                userId,
                monthKey,
                Number(ov.clientesEnElMes) || 0,
                Number(ov.clientesPerdidosMes) || 0
              );
              changed = true;
            }
          }
          if (changed) {
            finalChurn = await getMonthlyChurnOverridesForUser(userId);
          }
        }

        // Seed latest knowledge backup if none exists yet
        let finalBackup = existingBackup;
        if (
          !finalBackup &&
          body.latestBackup &&
          typeof body.latestBackup === "object" &&
          typeof body.latestBackup.glossaryText === "string" &&
          typeof body.latestBackup.promosText === "string"
        ) {
          finalBackup = await createKnowledgeBackupForUser(userId, body.latestBackup);
        }

        return res.json({
          user: req.dbUser,
          audits: finalAudits,
          trainingExamples: finalTraining,
          settings: finalSettings,
          churnOverrides: finalChurn,
          latestBackup: finalBackup,
          autonomousRuns: existingRuns,
          dailySpend: existingSpend
        });
      } catch (err: any) {
        console.error("Error in /api/db/bootstrap:", err);
        return res.status(500).json({
          error: err?.message || "No se pudo sincronizar la información del usuario."
        });
      }
    });

    app.get("/api/db/audits", requireAuth, async (req: AuthRequest, res) => {
      try {
        const list = await listAuditsForUser(req.dbUser!.id);
        return res.json({ audits: list });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "No se pudieron listar las auditorías." });
      }
    });

    app.post("/api/db/audits", requireAuth, async (req: AuthRequest, res) => {
      try {
        const userId = req.dbUser!.id;
        const body = req.body || {};
        if (Array.isArray(body.audits)) {
          const valid = body.audits.filter(
            (a: any) => a && typeof a === "object" && typeof a.operadorAuditado === "string"
          );
          const savedCount = await bulkUpsertAuditsForUser(userId, valid);
          return res.json({ ok: true, savedCount });
        }
        if (!body.audit || typeof body.audit !== "object") {
          return res.status(400).json({ error: "Se requiere un objeto 'audit' válido." });
        }
        const saved = await upsertAuditForUser(userId, body.audit);
        return res.json({ ok: true, audit: saved });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "No se pudo guardar la auditoría." });
      }
    });

    app.get("/api/db/training-examples", requireAuth, async (req: AuthRequest, res) => {
      try {
        const examples = await listTrainingExamplesForUser(req.dbUser!.id);
        return res.json({ examples });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudieron cargar los casos de autoalimentación."
        });
      }
    });

    app.post("/api/db/training-examples", requireAuth, async (req: AuthRequest, res) => {
      try {
        const body = req.body || {};
        if (!Array.isArray(body.examples)) {
          return res.status(400).json({ error: "Se requiere un arreglo 'examples' válido." });
        }
        const saved = await replaceTrainingExamplesForUser(req.dbUser!.id, body.examples);
        autonomousState.trainingExamples = saved;
        return res.json({ ok: true, examples: saved });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar la base de autoalimentación."
        });
      }
    });

    app.put("/api/db/settings", requireAuth, async (req: AuthRequest, res) => {
      try {
        const userId = req.dbUser!.id;
        const body = req.body || {};
        const existing = await getWorkspaceSettingsForUser(userId);
        const merged: PersistedWorkspaceSettings = {
          glossaryText:
            typeof body.glossaryText === "string"
              ? body.glossaryText
              : existing?.glossaryText || OFFICIAL_GLOSSARY_BOT,
          promosText:
            typeof body.promosText === "string"
              ? body.promosText
              : existing?.promosText || OFFICIAL_RETENTION_PROMOS,
          keywordRigidity: body.keywordRigidity
            ? sanitizeKeywordRigidityConfig(body.keywordRigidity)
            : existing?.keywordRigidity || sanitizeKeywordRigidityConfig(null),
          llmProvider:
            body.llmProvider === "copilot" || body.llmProvider === "gemini"
              ? body.llmProvider
              : existing?.llmProvider || "gemini",
          fallbackToGemini:
            typeof body.fallbackToGemini === "boolean"
              ? body.fallbackToGemini
              : existing?.fallbackToGemini ?? true,
          injectLearnedBackup:
            typeof body.injectLearnedBackup === "boolean"
              ? body.injectLearnedBackup
              : existing?.injectLearnedBackup ?? true,
          maxDailyBudgetUsd:
            typeof body.maxDailyBudgetUsd === "number" && body.maxDailyBudgetUsd > 0
              ? body.maxDailyBudgetUsd
              : existing?.maxDailyBudgetUsd ?? 5,
          autonomousConfig: body.autonomousConfig
            ? sanitizeAutonomousConfig(body.autonomousConfig, autonomousState.config)
            : existing?.autonomousConfig || null
        };
        const saved = await upsertWorkspaceSettingsForUser(userId, merged);
        if (saved.glossaryText.trim()) {
          autonomousState.customGlossaryText = saved.glossaryText;
        }
        if (saved.promosText.trim()) {
          autonomousState.customPromosText = saved.promosText;
        }
        if (saved.keywordRigidity) {
          autonomousState.keywordRules = saved.keywordRigidity;
        }
        autonomousState.config = sanitizeAutonomousConfig(
          {
            ...(saved.autonomousConfig || {}),
            provider: saved.llmProvider,
            fallbackToGemini: saved.fallbackToGemini,
            injectLearnedBackup: saved.injectLearnedBackup,
            maxDailyBudgetUsd: saved.maxDailyBudgetUsd
          },
          autonomousState.config
        );
        syncAutonomousScheduler();
        return res.json({ ok: true, settings: saved });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar la configuración del espacio."
        });
      }
    });

    app.post("/api/db/knowledge-backup", requireAuth, async (req: AuthRequest, res) => {
      try {
        const body = req.body || {};
        if (typeof body.glossaryText !== "string" || typeof body.promosText !== "string") {
          return res.status(400).json({
            error: "El backup BKCP requiere glossaryText y promosText válidos."
          });
        }
        const snapshot: KnowledgeBackupSnapshot = {
          version: String(body.version || "1.0"),
          createdAt: String(body.createdAt || new Date().toISOString()),
          sourceEngine: body.sourceEngine === "copilot" ? "copilot" : "gemini",
          glossaryText: body.glossaryText,
          promosText: body.promosText,
          keywordRigidity: sanitizeKeywordRigidityConfig(body.keywordRigidity),
          learnedLessons: Array.isArray(body.learnedLessons)
            ? body.learnedLessons.slice(0, 30)
            : [],
          trainingExamples: Array.isArray(body.trainingExamples)
            ? body.trainingExamples
                .map(sanitizeTrainingExample)
                .filter((x: TrainingChatExample | null): x is TrainingChatExample => Boolean(x))
                .slice(0, 60)
            : undefined,
          auditsAnalyzedCount: Number(body.auditsAnalyzedCount) || 0,
          avgHistoricalScorePct: Number(body.avgHistoricalScorePct) || 0,
          notes: typeof body.notes === "string" ? body.notes.slice(0, 400) : undefined
        };
        const saved = await createKnowledgeBackupForUser(req.dbUser!.id, snapshot);
        return res.json({ ok: true, snapshot: saved });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar el backup de conocimiento."
        });
      }
    });

    app.put("/api/db/churn-overrides", requireAuth, async (req: AuthRequest, res) => {
      try {
        const { monthKey, clientesEnElMes, clientesPerdidosMes } = req.body || {};
        if (typeof monthKey !== "string" || !/^\d{4}-\d{2}$/.test(monthKey)) {
          return res.status(400).json({ error: "Se requiere un monthKey válido (YYYY-MM)." });
        }
        await upsertMonthlyChurnOverrideForUser(
          req.dbUser!.id,
          monthKey,
          Number(clientesEnElMes) || 0,
          Number(clientesPerdidosMes) || 0
        );
        return res.json({ ok: true });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar la métrica mensual de churn."
        });
      }
    });

    app.post("/api/db/autonomous-run", requireAuth, async (req: AuthRequest, res) => {
      try {
        const record = req.body as AutonomousRunRecord;
        if (!record || typeof record.runId !== "string") {
          return res.status(400).json({ error: "Se requiere un registro de ejecución válido." });
        }
        await recordAutonomousRunForUser(req.dbUser!.id, record);
        return res.json({ ok: true });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo guardar el historial de ejecución autónoma."
        });
      }
    });

    app.post("/api/db/spend", requireAuth, async (req: AuthRequest, res) => {
      try {
        const today = new Date().toISOString().split("T")[0];
        const usage = req.body?.usage as AiUsageCostRecord | undefined;
        if (!usage || typeof usage !== "object") {
          return res.status(400).json({ error: "Se requiere un objeto 'usage' válido." });
        }
        const saved = await addDailyAiSpendForUser(req.dbUser!.id, today, usage);
        return res.json({ ok: true, dailySpend: saved });
      } catch (err: any) {
        return res.status(500).json({
          error: err?.message || "No se pudo registrar el consumo diario de IA."
        });
      }
    });

    // Ensure any unmatched /api/* route or JSON body error always returns JSON, never HTML
    app.all("/api/*", (_req, res) => {
      res.status(404).json({ error: "Ruta de API no encontrada." });
    });

    app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.path.startsWith("/api/")) {
        console.error("API middleware error:", err);
        const status = err?.status || err?.statusCode || 500;
        const message =
          err?.type === "entity.too.large"
            ? "El archivo adjunto supera el tamaño máximo permitido."
            : err?.message || "Error interno del servidor API.";
        return res.status(status).json({ error: message });
      }
      return next(err);
    });

    console.log(`Starting server on port ${PORT}...`);

    if (process.env.NODE_ENV !== "production") {
      console.log("Using Vite development middleware");
      const vite = await createViteServer({
        plugins: [
          {
            name: "disable-hmr-ws",
            transform(code, id) {
              if (id.endsWith("vite/dist/client/client.mjs")) {
                return code.replace(
                  "transport.connect(createHMRHandler(handleMessage));",
                  "/* HMR disabled: WebSocket connection skipped */"
                );
              }
            }
          }
        ],
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          allowedHosts: true,
        },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      console.log("Serving static production build from dist/");
      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server is live at http://0.0.0.0:${PORT}`);
    });
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;
    server.requestTimeout = 180000;

    const shutdown = () => {
      if (autonomousState.schedulerTimer) {
        clearInterval(autonomousState.schedulerTimer);
        autonomousState.schedulerTimer = null;
      }
      server.close(() => {
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (e) {
    console.error("FAILED TO START SERVER:", e);
    process.exit(1);
  }
}

startServer();
