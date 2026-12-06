import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Cpu,
  DatabaseBackup,
  Download,
  Upload,
  Play,
  Save,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Clock,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  Loader2,
  ListChecks,
  DollarSign,
  BellRing
} from 'lucide-react';
import type {
  AutonomousBatchProgress,
  AutonomousConfig,
  AutonomousRunRecord,
  AutonomousSamplingMode,
  ChatAudit,
  DailyBudgetStatus,
  IntegrationConnectorStatus,
  KeywordRigidityConfig,
  KnowledgeBackupSnapshot,
  LlmProviderId,
  LlmProviderStatus,
  TrainingChatExample
} from '../types';
import {
  createKnowledgeBackupSnapshot,
  distillLearnedInsightsFromAudits,
  loadKnowledgeBackupFromLocal,
  restoreStoredAuditsFromBackup,
  restoreTrainingExamplesFromBackup,
  saveKnowledgeBackupToLocal
} from '../utils/knowledgeBackup';
import { downloadBlob } from '../utils/fileDownload';
import { sanitizeBudgetUsd } from '../utils/budgetMonitor';
import { apiFetch } from '../lib/apiFetch';

interface AutonomousEnginePanelProps {
  glossaryText: string;
  onGlossaryChange: (text: string) => void;
  promosText: string;
  onPromosChange: (text: string) => void;
  keywordRigidity: KeywordRigidityConfig;
  onKeywordConfigChange: (config: KeywordRigidityConfig) => void;
  llmProvider: LlmProviderId;
  onProviderChange: (provider: LlmProviderId) => void;
  fallbackToGemini: boolean;
  onFallbackChange: (val: boolean) => void;
  injectLearnedBackup: boolean;
  onInjectBackupChange: (val: boolean) => void;
  maxDailyBudgetUsd: number;
  onMaxDailyBudgetChange: (amount: number) => void;
  budgetStatus: DailyBudgetStatus;
  onServerBudgetStatus: (status: DailyBudgetStatus) => void;
  storageVersion: number;
  trainingExamples: TrainingChatExample[];
  onAuditsCompleted: (audits: ChatAudit[]) => void;
  onOpenAudit: (audit: ChatAudit) => void;
  onTrainingExamplesRestored?: (examples: TrainingChatExample[]) => void;
  authFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  isAuthenticated?: boolean;
  dbAutonomousRuns?: AutonomousRunRecord[];
  dbAutonomousConfig?: AutonomousConfig | null;
  dbLatestBackup?: KnowledgeBackupSnapshot | null;
}

const DEFAULT_CLIENT_AUTONOMOUS_CONFIG: AutonomousConfig = {
  enabled: false,
  provider: 'gemini',
  fallbackToGemini: true,
  samplingMode: 'PERCENTAGE',
  dailyPercentage: 10,
  fixedDailyQuota: 15,
  minDailyAudits: 3,
  maxDailyAudits: 50,
  intervalMinutes: 60,
  estimatedDailyVolume: 120,
  stratifiedByOperator: true,
  injectLearnedBackup: true,
  maxDailyBudgetUsd: 5
};

function calculateClientDailyQuota(totalDailyVolume: number, config: AutonomousConfig): number {
  const N = Math.max(0, Math.round(totalDailyVolume));
  if (N === 0) return 0;

  let rawQuota = config.fixedDailyQuota;
  if (config.samplingMode === 'PERCENTAGE') {
    rawQuota = Math.round((N * config.dailyPercentage) / 100);
    rawQuota = Math.max(config.minDailyAudits, Math.min(config.maxDailyAudits, rawQuota));
  } else if (config.samplingMode === 'STATISTICAL') {
    const z2p1p = 1.96 * 1.96 * 0.25;
    const e2 = 0.05 * 0.05;
    const cochran = (N * z2p1p) / (e2 * Math.max(1, N - 1) + z2p1p);
    rawQuota = Math.ceil(cochran);
    rawQuota = Math.max(config.minDailyAudits, Math.min(config.maxDailyAudits, rawQuota));
  } else {
    rawQuota = Math.max(1, Math.min(config.maxDailyAudits, config.fixedDailyQuota));
  }
  return Math.max(1, Math.min(N, rawQuota));
}

const buildSampleDailyBatch = () => {
  const today = new Date().toISOString().split('T')[0];
  return [
    {
      sessionId: `BM-DAY-${today}-01`,
      canalAuditado: 'WhatsApp IN',
      operadorAuditado: 'Bot - Centofanti Matias',
      fechaConversacion: today,
      horaConversacion: '09:40',
      dniCliente: '00567890',
      chatTranscript: `[09:40] Cliente: Hola, quiero dar de baja Clarín.com y 365 porque aumentó mucho.\n[09:41] Operador: ¡Hola Laura! Soy Matías Centofanti de 365, ¡muchas gracias por contactarte! Aguardame un momento que verifico tu cuenta.\n[09:42] Cliente: Mi DNI es 00567890.\n[09:43] Operador: Visualizo tu Combo Clarín.com + 365 Clásica. Te ofrezco Clarín.com a $1.220 por mes durante 9 meses y 100% de bonificación en Abono Suscriptor por 9 meses. Finalizado el plazo de promoción abonarás precio de lista vigente.\n[09:44] Cliente: Perfecto, acepto.\n[09:45] Operador: ¡Excelente! Resumen: aplicamos $1.220 por 9 meses + Abono bonificado desde el próximo cierre. Tu gestión es CTR-48912. ¡Excelente día!`
    },
    {
      sessionId: `BM-DAY-${today}-02`,
      canalAuditado: 'WhatsApp WAme',
      operadorAuditado: 'Bot - Romano Julian',
      fechaConversacion: today,
      horaConversacion: '11:15',
      dniCliente: '00881234',
      chatTranscript: `[11:15] Cliente: Necesito cancelar mi suscripción de Clarín.\n[11:20] Operador: hola decime dni\n[11:21] Cliente: 00881234\n[11:29] Operador: listo ya te cargue la baja saludos`
    },
    {
      sessionId: `BM-DAY-${today}-03`,
      canalAuditado: 'WhatsApp OUT',
      operadorAuditado: 'Bot - Muñoz Sabina',
      fechaConversacion: today,
      horaConversacion: '14:05',
      dniCliente: '00224567',
      chatTranscript: `[14:05] Operador: Buenas tardes! Mi nombre es Sabina Muñoz de 365, ¡muchas gracias por contactarse con nosotros! Le pido un momento para verificar su información.\n[14:06] Cliente: Quiero dar de baja YA, no quiero promociones, sino voy a Defensa al Consumidor.\n[14:07] Operador: Entiendo perfectamente su solicitud. Procedo con la baja inmediata de su suscripción bajo gestión CTR-55019. ¿Puedo ayudarle en algo más?\n[14:08] Cliente: No, gracias.\n[14:09] Operador: Gracias por haberse comunicado con 365. ¡Saludos!`
    },
    {
      sessionId: `BM-DAY-${today}-04`,
      canalAuditado: 'Webchat',
      operadorAuditado: 'Bot - Raso Melisa',
      fechaConversacion: today,
      horaConversacion: '16:12',
      dniCliente: '00990112',
      chatTranscript: `[16:12] Cliente: Hola, quiero bajar mi tarjeta 365 porque casi no la uso.\n[16:13] Operador: ¡Buenas tardes! Soy Melisa Raso de 365, muchas gracias por contactarte. ¿Me confirmás tu DNI para revisar tu cuenta?\n[16:14] Cliente: 00990112\n[16:15] Operador: Gracias. Veo que tenés Clarín Digital en sistemas; procedo a darlo de baja y dar de alta Clarín.com a $1.220 por 9 meses con 100% bonificación en Abono Suscriptor. ¿Confirmamos?\n[16:16] Cliente: Sí, dale.\n[16:17] Operador: Gestión registrada bajo CTR-61022. ¡Que tengas excelente tarde!`
    },
    {
      sessionId: `BM-DAY-${today}-05`,
      canalAuditado: 'Mail',
      operadorAuditado: 'Bot - Centofanti Matias',
      fechaConversacion: today,
      horaConversacion: '17:05',
      dniCliente: '00445566',
      chatTranscript: `De: carlos.gomez@gmail.com\nPara: atencion@clientes.clarin.com\nFecha: ${today} 16:40\nAsunto: Solicitud de baja suscripción Clarín.com + 365\n\nHola, escribo para solicitar la baja de mi suscripción porque aumentó mucho. Mi DNI es 00445566.\n\n---\nDe: Matías Centofanti <atencion@clientes.clarin.com>\nPara: carlos.gomez@gmail.com\nFecha: ${today} 17:05\nAsunto: Re: Solicitud de baja suscripción Clarín.com + 365\n\nEstimado Carlos,\nMi nombre es Matías Centofanti de 365, muchas gracias por contactarte con nosotros.\nRevisé tu cuenta (DNI 00445566) y podemos ofrecerte mantener Clarín.com a $1.220 por mes durante 9 meses más 100% de bonificación en el Abono Suscriptor por 9 meses. Te aclaro que finalizado el plazo de promoción abonarás el precio de lista vigente.\nSi te parece conveniente, respondeme este correo para aplicarlo de inmediato.\nSaludos cordiales,\nMatías Centofanti`
    }
  ];
};

export const AutonomousEnginePanel: React.FC<AutonomousEnginePanelProps> = ({
  glossaryText,
  onGlossaryChange,
  promosText,
  onPromosChange,
  keywordRigidity,
  onKeywordConfigChange,
  llmProvider,
  onProviderChange,
  fallbackToGemini,
  onFallbackChange,
  injectLearnedBackup,
  onInjectBackupChange,
  maxDailyBudgetUsd,
  onMaxDailyBudgetChange,
  budgetStatus,
  onServerBudgetStatus,
  storageVersion,
  trainingExamples,
  onAuditsCompleted,
  onOpenAudit,
  onTrainingExamplesRestored,
  authFetch,
  isAuthenticated = false,
  dbAutonomousRuns,
  dbAutonomousConfig,
  dbLatestBackup
}) => {
  const [providers, setProviders] = useState<LlmProviderStatus[]>([]);
  const [connectors, setConnectors] = useState<IntegrationConnectorStatus[]>([]);
  const [config, setConfig] = useState<AutonomousConfig>({
    ...DEFAULT_CLIENT_AUTONOMOUS_CONFIG,
    ...(dbAutonomousConfig || {}),
    provider: llmProvider,
    fallbackToGemini,
    injectLearnedBackup,
    maxDailyBudgetUsd
  });
  const [auditedTodayCount, setAuditedTodayCount] = useState(0);
  const [runs, setRuns] = useState<AutonomousRunRecord[]>(() => dbAutonomousRuns || []);
  const [batchProgress, setBatchProgress] = useState<AutonomousBatchProgress | null>(null);
  const [forceReaudit, setForceReaudit] = useState(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [isResettingQueue, setIsResettingQueue] = useState(false);
  const [isSyncingBackup, setIsSyncingBackup] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'ok' | 'error';
    message: string;
  } | null>(null);

  const reconciledRunIdsRef = useRef<Set<string>>(
    new Set((dbAutonomousRuns || []).map((r) => r.runId))
  );
  const wasRunningRef = useRef(false);

  const [showSampleBatchBox, setShowSampleBatchBox] = useState(false);
  const [batchJsonText, setBatchJsonText] = useState('');
  const [localBackup, setLocalBackup] = useState<KnowledgeBackupSnapshot | null>(() =>
    dbLatestBackup || loadKnowledgeBackupFromLocal()
  );
  const [serverBackupInfo, setServerBackupInfo] = useState<{
    exists: boolean;
    createdAt?: string;
    sourceEngine?: LlmProviderId;
    auditsAnalyzedCount?: number;
  }>(() =>
    dbLatestBackup
      ? {
          exists: true,
          createdAt: dbLatestBackup.createdAt,
          sourceEngine: dbLatestBackup.sourceEngine,
          auditsAnalyzedCount: dbLatestBackup.auditsAnalyzedCount
        }
      : { exists: false }
  );

  const distilled = useMemo(() => {
    void storageVersion;
    return distillLearnedInsightsFromAudits();
  }, [storageVersion]);

  const activeTrainingExamples = useMemo(
    () => (Array.isArray(trainingExamples) ? trainingExamples.filter((ex) => ex.active) : []),
    [trainingExamples]
  );

  const previewQuota = useMemo(
    () => calculateClientDailyQuota(config.estimatedDailyVolume, config),
    [config]
  );

  const reconcileCompletedRuns = (serverRuns: AutonomousRunRecord[]) => {
    if (!Array.isArray(serverRuns) || serverRuns.length === 0) return;
    const newlyDiscovered: AutonomousRunRecord[] = [];
    for (const run of serverRuns) {
      if (run && run.runId && !reconciledRunIdsRef.current.has(run.runId)) {
        reconciledRunIdsRef.current.add(run.runId);
        newlyDiscovered.push(run);
      }
    }
    if (newlyDiscovered.length === 0) return;

    const auditsToSave: ChatAudit[] = [];
    for (const run of newlyDiscovered) {
      for (const item of run.items || []) {
        if (item?.audit) {
          auditsToSave.push(item.audit);
        }
      }
      if (isAuthenticated && authFetch) {
        void authFetch('/api/db/autonomous-run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(run)
        }).catch(() => null);
      }
    }
    if (auditsToSave.length > 0) {
      onAuditsCompleted(auditsToSave);
    }
  };

  const applyAutonomousStatusPayload = (data: any, fromPolling = false) => {
    if (!data || typeof data !== 'object') return;
    if (data.config && !fromPolling) {
      setConfig((prev) => ({
        ...prev,
        ...data.config,
        provider: llmProvider,
        fallbackToGemini,
        injectLearnedBackup,
        maxDailyBudgetUsd
      }));
    }
    if (data.budgetStatus) {
      onServerBudgetStatus(data.budgetStatus);
    }
    if (typeof data.auditedTodayCount === 'number') {
      setAuditedTodayCount(data.auditedTodayCount);
    }
    const serverRuns = Array.isArray(data.runs) ? (data.runs as AutonomousRunRecord[]) : [];
    if (serverRuns.length > 0) {
      setRuns((prev) => {
        const map = new Map<string, AutonomousRunRecord>();
        for (const r of prev) map.set(r.runId, r);
        for (const r of serverRuns) map.set(r.runId, r);
        return Array.from(map.values())
          .sort((a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime())
          .slice(0, 20);
      });
      reconcileCompletedRuns(serverRuns);
    }

    const serverIsRunning = Boolean(data.isRunning);
    setBatchProgress(data.progress || null);
    setIsRunningBatch(serverIsRunning);

    if (fromPolling && wasRunningRef.current && !serverIsRunning) {
      if (data.lastRunError) {
        setStatusFeedback({
          type: 'error',
          message: String(data.lastRunError)
        });
      } else if (serverRuns.length > 0) {
        const latest = serverRuns[0];
        setStatusFeedback({
          type: latest.failedCount > 0 && latest.auditedCount === 0 ? 'error' : 'ok',
          message:
            latest.sampledCount === 0
              ? latest.sourceNote ||
                'No se encontraron interacciones nuevas para auditar hoy. Conectá Botmaker o cargá un lote de prueba.'
              : `Muestreo finalizado (${latest.runId}): ${latest.auditedCount}/${latest.sampledCount} gestiones auditadas con ${latest.providerUsed === 'copilot' ? 'Copilot API' : 'Gemini'}${latest.pausedByBudget ? ' · Pausado por límite de presupuesto' : ''}.`
        });
      }
    }
    wasRunningRef.current = serverIsRunning;
  };

  const refreshAllStatus = async () => {
    setIsLoadingStatus(true);
    try {
      const [llmRes, intRes, autoRes, bkRes] = await Promise.all([
        apiFetch('/api/llm/status'),
        apiFetch('/api/integrations/status'),
        apiFetch('/api/autonomous/status'),
        apiFetch('/api/knowledge-backup')
      ]);

      if (llmRes.ok) {
        const data = await llmRes.json();
        setProviders(Array.isArray(data.providers) ? data.providers : []);
      }
      if (intRes.ok) {
        const data = await intRes.json();
        setConnectors(Array.isArray(data.connectors) ? data.connectors : []);
      }
      if (autoRes.ok) {
        const data = await autoRes.json();
        applyAutonomousStatusPayload(data, false);
      }
      if (bkRes.ok) {
        const data = await bkRes.json();
        if (data.exists && data.snapshot) {
          setServerBackupInfo({
            exists: true,
            createdAt: data.snapshot.createdAt,
            sourceEngine: data.snapshot.sourceEngine,
            auditsAnalyzedCount: data.snapshot.auditsAnalyzedCount
          });
        }
      }
    } catch {
      // ignore initial status fetch errors
    } finally {
      setIsLoadingStatus(false);
    }
  };

  useEffect(() => {
    void refreshAllStatus();
  }, []);

  useEffect(() => {
    if (Array.isArray(dbAutonomousRuns) && dbAutonomousRuns.length > 0) {
      for (const r of dbAutonomousRuns) {
        if (r?.runId) reconciledRunIdsRef.current.add(r.runId);
      }
      setRuns((prev) => {
        const map = new Map<string, AutonomousRunRecord>();
        for (const r of prev) map.set(r.runId, r);
        for (const r of dbAutonomousRuns) map.set(r.runId, r);
        return Array.from(map.values())
          .sort((a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime())
          .slice(0, 20);
      });
    }
  }, [dbAutonomousRuns]);

  useEffect(() => {
    if (dbAutonomousConfig) {
      setConfig((prev) => ({
        ...prev,
        ...dbAutonomousConfig,
        provider: llmProvider,
        fallbackToGemini,
        injectLearnedBackup,
        maxDailyBudgetUsd
      }));
    }
  }, [dbAutonomousConfig]);

  useEffect(() => {
    if (dbLatestBackup) {
      setLocalBackup(dbLatestBackup);
      setServerBackupInfo({
        exists: true,
        createdAt: dbLatestBackup.createdAt,
        sourceEngine: dbLatestBackup.sourceEngine,
        auditsAnalyzedCount: dbLatestBackup.auditsAnalyzedCount
      });
    }
  }, [dbLatestBackup]);

  useEffect(() => {
    setConfig((prev) => ({
      ...prev,
      provider: llmProvider,
      fallbackToGemini,
      injectLearnedBackup,
      maxDailyBudgetUsd
    }));
  }, [llmProvider, fallbackToGemini, injectLearnedBackup, maxDailyBudgetUsd]);

  // Poll server while a batch is actively running (every 2s) or while scheduled cron is active (every 30s)
  useEffect(() => {
    if (!isRunningBatch && !config.enabled) return;
    const pollIntervalMs = isRunningBatch ? 2000 : 30000;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch('/api/autonomous/status');
        if (!res.ok) return;
        const data = await res.json();
        applyAutonomousStatusPayload(data, true);
      } catch {
        // ignore transient network errors during poll
      }
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [isRunningBatch, config.enabled, isAuthenticated]);

  const handleSaveAutonomousConfig = async (overrideConfig?: AutonomousConfig) => {
    const targetConfig = overrideConfig || config;
    setIsSavingConfig(true);
    setStatusFeedback(null);
    try {
      const res = await apiFetch('/api/autonomous/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: targetConfig,
          customGlossaryText: glossaryText,
          customPromosText: promosText,
          keywordRules: keywordRigidity,
          learnedLessons: distilled.learnedLessons,
          trainingExamples: activeTrainingExamples
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo guardar la configuración autónoma.');
      }
      if (data.config) {
        setConfig(data.config);
      }
      if (data.budgetStatus) {
        onServerBudgetStatus(data.budgetStatus);
      }
      if (isAuthenticated && authFetch) {
        void authFetch('/api/db/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            llmProvider: targetConfig.provider,
            fallbackToGemini: targetConfig.fallbackToGemini,
            injectLearnedBackup: targetConfig.injectLearnedBackup,
            maxDailyBudgetUsd: sanitizeBudgetUsd(targetConfig.maxDailyBudgetUsd),
            autonomousConfig: data.config || targetConfig
          })
        }).catch(() => null);
      }
      setStatusFeedback({
        type: 'ok',
        message: `Configuración guardada (${targetConfig.provider === 'copilot' ? 'Microsoft Copilot API' : 'Google Gemini'} · Cupo diario estimado: ${data.estimatedDailyQuota ?? previewQuota} chats · Presupuesto máximo: $${sanitizeBudgetUsd(targetConfig.maxDailyBudgetUsd).toFixed(2)} USD/día).`
      });
    } catch (err: any) {
      setStatusFeedback({
        type: 'error',
        message: err?.message || 'Error al guardar la configuración autónoma.'
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleResetTodayQueue = async () => {
    setIsResettingQueue(true);
    setStatusFeedback(null);
    try {
      const res = await apiFetch('/api/autonomous/reset-today', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo reiniciar la cola del día.');
      }
      setAuditedTodayCount(Number(data.auditedTodayCount) || 0);
      setStatusFeedback({
        type: 'ok',
        message: 'Cola diaria reiniciada. Todas las conversaciones elegibles vuelven a entrar en el muestreo aleatorio.'
      });
    } catch (err: any) {
      setStatusFeedback({
        type: 'error',
        message: err?.message || 'Error al reiniciar la cola de hoy.'
      });
    } finally {
      setIsResettingQueue(false);
    }
  };

  const handleRunAutonomousBatch = async () => {
    setIsRunningBatch(true);
    wasRunningRef.current = true;
    setStatusFeedback(null);
    try {
      let parsedCandidates: unknown[] | undefined;
      if (batchJsonText.trim()) {
        const raw = JSON.parse(batchJsonText);
        if (!Array.isArray(raw)) {
          throw new Error('El JSON del lote debe ser un arreglo de chats ([{ ... }]).');
        }
        parsedCandidates = raw;
      }

      const payload = JSON.stringify({
        config,
        customGlossaryText: glossaryText,
        customPromosText: promosText,
        keywordRules: keywordRigidity,
        learnedLessons: distilled.learnedLessons,
        trainingExamples: activeTrainingExamples,
        candidates: parsedCandidates,
        totalVolume: config.estimatedDailyVolume,
        forceReaudit
      });

      const startRes = await apiFetch('/api/autonomous/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      });

      if (startRes.status === 404) {
        const syncRes = await apiFetch('/api/autonomous/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload
        });
        const data = await syncRes.json();
        if (!syncRes.ok) {
          throw new Error(data?.error || 'No se pudo ejecutar el lote autónomo.');
        }

        const record = data as AutonomousRunRecord;
        reconciledRunIdsRef.current.add(record.runId);
        setRuns((prev) => [record, ...prev].slice(0, 20));
        if (record.budgetStatus) {
          onServerBudgetStatus(record.budgetStatus);
        }
        const completedAudits = record.items
          .map((item) => item.audit)
          .filter((a): a is ChatAudit => Boolean(a));
        if (completedAudits.length > 0) {
          onAuditsCompleted(completedAudits);
        }
        if (isAuthenticated && authFetch) {
          void authFetch('/api/db/autonomous-run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(record)
          }).catch(() => null);
        }
        setAuditedTodayCount((prev) => prev + record.auditedCount);
        setIsRunningBatch(false);
        wasRunningRef.current = false;
        setStatusFeedback({
          type: record.failedCount > 0 && record.auditedCount === 0 ? 'error' : 'ok',
          message:
            record.sampledCount === 0
              ? record.sourceNote ||
                'No se encontraron chats nuevos para auditar hoy. Conectá BOTMAKER_ACCESS_TOKEN o cargá un lote de prueba.'
              : `Muestreo finalizado (${record.runId}): ${record.auditedCount}/${record.sampledCount} chats auditados con ${record.providerUsed === 'copilot' ? 'Copilot API' : 'Gemini'}.`
        });
        return;
      }

      const startData = await startRes.json();
      if (!startRes.ok) {
        if (startData?.budgetStatus) {
          onServerBudgetStatus(startData.budgetStatus);
        }
        throw new Error(startData?.error || 'No se pudo iniciar el lote autónomo.');
      }

      setBatchProgress(startData.progress || null);
      setStatusFeedback({
        type: 'ok',
        message: 'Lote autónomo iniciado en segundo plano. Actualizando resultados en tiempo real...'
      });
    } catch (err: any) {
      setIsRunningBatch(false);
      wasRunningRef.current = false;
      setBatchProgress(null);
      setStatusFeedback({
        type: 'error',
        message: err?.message || 'Error al ejecutar la auditoría autónoma.'
      });
    }
  };

  const handleCreateAndSyncBackup = async () => {
    setIsSyncingBackup(true);
    setStatusFeedback(null);
    try {
      const snapshot = createKnowledgeBackupSnapshot({
        sourceEngine: llmProvider,
        glossaryText,
        promosText,
        keywordRigidity,
        includeAudits: true
      });
      saveKnowledgeBackupToLocal(snapshot);
      setLocalBackup(snapshot);

      const [bkRes] = await Promise.all([
        apiFetch('/api/knowledge-backup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot)
        }),
        apiFetch('/api/autonomous/configure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config,
            customGlossaryText: glossaryText,
            customPromosText: promosText,
            keywordRules: keywordRigidity,
            learnedLessons: snapshot.learnedLessons,
            trainingExamples: activeTrainingExamples
          })
        }),
        ...(isAuthenticated && authFetch
          ? [
              authFetch('/api/db/knowledge-backup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(snapshot)
              }).catch(() => null)
            ]
          : [])
      ]);

      if (bkRes.ok) {
        const bkData = await bkRes.json();
        setServerBackupInfo({
          exists: true,
          createdAt: bkData.snapshot?.createdAt || snapshot.createdAt,
          sourceEngine: snapshot.sourceEngine,
          auditsAnalyzedCount: snapshot.auditsAnalyzedCount
        });
      }

      setStatusFeedback({
        type: 'ok',
        message: `Backup BKCP creado y sincronizado (${snapshot.auditsAnalyzedCount} auditorías estudiadas · ${snapshot.learnedLessons.length} lecciones · ${activeTrainingExamples.length} casos supervisados activos).`
      });
    } catch (err: any) {
      setStatusFeedback({
        type: 'error',
        message: err?.message || 'No se pudo sincronizar el backup BKCP.'
      });
    } finally {
      setIsSyncingBackup(false);
    }
  };

  const handleDownloadBackupJson = () => {
    const snapshot = createKnowledgeBackupSnapshot({
      sourceEngine: llmProvider,
      glossaryText,
      promosText,
      keywordRigidity,
      includeAudits: true
    });
    saveKnowledgeBackupToLocal(snapshot);
    setLocalBackup(snapshot);

    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const dateStamp = new Date().toISOString().split('T')[0];
    downloadBlob(blob, `auditia-bkcp-aprendizaje-${dateStamp}.json`);
  };

  const handleRestoreBackupFile = async (file: File | null) => {
    if (!file) return;
    setStatusFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as KnowledgeBackupSnapshot;
      if (!parsed || typeof parsed.glossaryText !== 'string' || typeof parsed.promosText !== 'string') {
        throw new Error('El archivo JSON no corresponde a un backup BKCP válido de AuditIA.');
      }

      onGlossaryChange(parsed.glossaryText);
      onPromosChange(parsed.promosText);
      if (parsed.keywordRigidity) {
        onKeywordConfigChange(parsed.keywordRigidity);
      }

      let restoredAuditsCount = 0;
      if (Array.isArray(parsed.storedAudits) && parsed.storedAudits.length > 0) {
        restoredAuditsCount = restoreStoredAuditsFromBackup(parsed.storedAudits);
      }

      let restoredTrainingCount = 0;
      let restoredTrainingList: TrainingChatExample[] = [];
      if (Array.isArray(parsed.trainingExamples) && parsed.trainingExamples.length > 0) {
        restoredTrainingList = restoreTrainingExamplesFromBackup(parsed.trainingExamples);
        restoredTrainingCount = restoredTrainingList.length;
        onTrainingExamplesRestored?.(restoredTrainingList);
      }

      saveKnowledgeBackupToLocal(parsed);
      setLocalBackup(parsed);

      await Promise.all([
        apiFetch('/api/knowledge-backup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed)
        }),
        ...(restoredTrainingList.length > 0
          ? [
              apiFetch('/api/training-examples', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ examples: restoredTrainingList })
              })
            ]
          : []),
        apiFetch('/api/autonomous/configure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config,
            customGlossaryText: parsed.glossaryText,
            customPromosText: parsed.promosText,
            keywordRules: parsed.keywordRigidity || keywordRigidity,
            learnedLessons: parsed.learnedLessons || [],
            trainingExamples: restoredTrainingList
          })
        }),
        ...(isAuthenticated && authFetch
          ? [
              authFetch('/api/db/knowledge-backup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(parsed)
              }).catch(() => null),
              ...(restoredTrainingList.length > 0
                ? [
                    authFetch('/api/db/training-examples', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ examples: restoredTrainingList })
                    }).catch(() => null)
                  ]
                : [])
            ]
          : [])
      ]);

      setStatusFeedback({
        type: 'ok',
        message: `Backup BKCP restaurado (${parsed.learnedLessons?.length || 0} lecciones aprendidas · ${restoredAuditsCount} auditorías históricas · ${restoredTrainingCount} casos autoalimentados recuperados).`
      });
    } catch (err: any) {
      setStatusFeedback({
        type: 'error',
        message: err?.message || 'Error al importar el archivo de backup BKCP.'
      });
    }
  };

  const copilotStatus = providers.find((p) => p.id === 'copilot');
  const geminiStatus = providers.find((p) => p.id === 'gemini');
  const botmakerConnected = connectors.find((c) => c.id === 'botmaker')?.configured;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">
            Motor IA Intercambiable · Muestreo Diario Aleatorio · Respaldo de Aprendizaje (BKCP)
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Autonomía Operativa, Copilot API y Backup de Conocimiento
          </h1>
        </div>
        <button
          type="button"
          onClick={refreshAllStatus}
          disabled={isLoadingStatus}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStatus ? 'animate-spin' : ''}`} />
          <span>Actualizar Estado</span>
        </button>
      </div>

      {statusFeedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-start gap-2.5 ${
            statusFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {statusFeedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span>{statusFeedback.message}</span>
        </div>
      )}

      {/* SECTION 1: AI ENGINE SWITCHER (GEMINI vs COPILOT API) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-4 h-4 text-brand-blue shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                1. Motor de Auditoría IA (Gemini vs. Copilot API)
              </h2>
              <p className="text-xs text-slate-500">
                Elegí qué API procesa las auditorías manuales y el muestreo autónomo diario.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-brand-blue" />
            Credenciales protegidas en servidor (.env)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {([
            {
              id: 'gemini' as LlmProviderId,
              title: 'Google Gemini',
              subtitle: 'gemini-3.1-flash-lite · Soporte nativo texto, imagen y PDF',
              status: geminiStatus
            },
            {
              id: 'copilot' as LlmProviderId,
              title: 'Microsoft Copilot API (Azure / OpenAI)',
              subtitle: 'Consume tu endpoint corporativo heredando el aprendizaje BKCP',
              status: copilotStatus
            }
          ]).map((card) => {
            const selected = llmProvider === card.id;
            const configured = Boolean(card.status?.configured);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onProviderChange(card.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2.5 ${
                  selected
                    ? 'bg-blue-50/70 border-brand-blue ring-1 ring-brand-blue/30'
                    : 'bg-slate-50/70 border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{card.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      configured
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {configured ? 'Conectado en servidor' : 'Pendiente .env'}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{card.subtitle}</p>
                <div className="text-[11px] font-mono text-slate-500 space-y-0.5">
                  <div>Modelo: {card.status?.model || (card.id === 'gemini' ? 'gemini-3.1-flash-lite' : 'gpt-4o')}</div>
                  {card.status?.endpointHost && <div>Host: {card.status.endpointHost}</div>}
                  {!configured && card.status?.envVars && (
                    <div className="text-amber-700">
                      Variables requeridas: {card.status.envVars.join(', ')}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={fallbackToGemini}
              onChange={(e) => onFallbackChange(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
            />
            <div className="text-xs">
              <div className="font-semibold text-slate-800">
                Respaldo automático a Gemini
              </div>
              <div className="text-slate-500">
                Si Copilot API devuelve error o no tiene credenciales aún, continúa con Gemini sin perder la auditoría.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={injectLearnedBackup}
              onChange={(e) => onInjectBackupChange(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
            />
            <div className="text-xs">
              <div className="font-semibold text-slate-800">
                Inyectar Backup de Aprendizaje (BKCP) al motor activo
              </div>
              <div className="text-slate-500">
                Transfiere a Copilot todas las reglas consolidadas, excepciones y patrones aprendidos con Gemini ({distilled.learnedLessons.length} lecciones).
              </div>
            </div>
          </label>
        </div>
      </section>

      {/* SECTION 1B: PRESUPUESTO DIARIO MÁXIMO EN USD Y ALERTA 80% */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <DollarSign className="w-4 h-4 text-brand-blue shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Presupuesto Diario Máximo en Dólares (USD)
              </h2>
              <p className="text-xs text-slate-500">
                Define el límite máximo diario de consumo estimado de IA. El sistema alertará automáticamente al auditor cuando supere el 80%.
              </p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border font-mono tabular-nums ${
              budgetStatus.isExceeded100Pct
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : budgetStatus.isWarning80Pct
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            {budgetStatus.isExceeded100Pct
              ? `Límite alcanzado (${budgetStatus.usagePct}%)`
              : budgetStatus.isWarning80Pct
                ? `Alerta >80% (${budgetStatus.usagePct}%)`
                : `Consumo normal (${budgetStatus.usagePct}%)`}
          </span>
        </div>

        {budgetStatus.isWarning80Pct && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
              budgetStatus.isExceeded100Pct
                ? 'bg-rose-50 border-rose-300 text-rose-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <BellRing
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                budgetStatus.isExceeded100Pct ? 'text-rose-600' : 'text-amber-600'
              }`}
            />
            <div className="space-y-0.5">
              <div className="font-bold">
                {budgetStatus.isExceeded100Pct
                  ? 'Alerta Crítica de Presupuesto: consumo diario alcanzó o superó el 100% del límite'
                  : 'Alerta de Presupuesto Diario: el consumo estimado de IA superó el 80% del límite'}
              </div>
              <p className="text-[11px] opacity-90">
                Consumo estimado hoy:{' '}
                <strong className="font-mono">${budgetStatus.estimatedDailySpendUsd.toFixed(4)} USD</strong>{' '}
                sobre un máximo de{' '}
                <strong className="font-mono">${budgetStatus.maxDailyBudgetUsd.toFixed(2)} USD</strong>{' '}
                ({budgetStatus.usagePct}%). Puedes ampliar el presupuesto diario o pausar el muestreo automático.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5 space-y-2">
            <label
              htmlFor="max-daily-budget-usd"
              className="block text-xs font-semibold text-slate-700"
            >
              Presupuesto Diario Máximo (USD)
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500">
                  $
                </span>
                <input
                  id="max-daily-budget-usd"
                  type="number"
                  min={0.05}
                  max={5000}
                  step={0.5}
                  value={maxDailyBudgetUsd}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      onMaxDailyBudgetChange(parsed);
                    }
                  }}
                  className="w-full pl-7 pr-12 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums font-semibold text-slate-900 outline-none focus:bg-white focus:border-brand-blue"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-400">
                  USD
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleSaveAutonomousConfig({
                    ...config,
                    maxDailyBudgetUsd: sanitizeBudgetUsd(maxDailyBudgetUsd)
                  })
                }
                disabled={isSavingConfig}
                className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Aplicar Límite
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] text-slate-500">Sugeridos:</span>
              {[1, 5, 15, 50].map((presetUsd) => (
                <button
                  key={presetUsd}
                  type="button"
                  onClick={() => onMaxDailyBudgetChange(presetUsd)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                    Math.abs(maxDailyBudgetUsd - presetUsd) < 0.01
                      ? 'bg-blue-50 border-brand-blue text-brand-blue'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  ${presetUsd.toFixed(2)}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-slate-500">Consumo estimado hoy: </span>
                <strong className="font-mono tabular-nums text-slate-900">
                  ${budgetStatus.estimatedDailySpendUsd.toFixed(4)} USD
                </strong>
                <span className="text-slate-400 font-mono">
                  {' '}
                  / ${budgetStatus.maxDailyBudgetUsd.toFixed(2)} USD
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                Restante: <strong>${budgetStatus.remainingUsd.toFixed(4)}</strong> ·{' '}
                {budgetStatus.auditsCountToday} auditorías ·{' '}
                {(
                  budgetStatus.totalInputTokensToday + budgetStatus.totalOutputTokensToday
                ).toLocaleString()}{' '}
                tokens
              </div>
            </div>

            <div className="relative w-full h-2.5 bg-slate-200 rounded-md overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  budgetStatus.isExceeded100Pct
                    ? 'bg-rose-600'
                    : budgetStatus.isWarning80Pct
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, budgetStatus.usagePct))}%` }}
              />
              {/* 80% Alert Marker */}
              <div
                title="Umbral de alerta al auditor (80%)"
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60"
                style={{ left: '80%' }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>0%</span>
              <span className="font-semibold text-amber-700">Alerta automática al 80%</span>
              <span>100% (${budgetStatus.maxDailyBudgetUsd.toFixed(2)})</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: AUTONOMOUS DAILY RANDOM AUDITOR */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Shuffle className="w-4 h-4 text-brand-blue shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                2. Auditoría Autónoma Diaria y Muestreo Aleatorio
              </h2>
              <p className="text-xs text-slate-500">
                Calcula la cantidad diaria automáticamente y selecciona conversaciones al azar desde tus APIs de software.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {connectors.map((c) => (
              <span
                key={c.id}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${
                  c.configured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {c.id.toUpperCase()}: {c.configured ? 'Conectado' : 'Pendiente'}
              </span>
            ))}
          </div>
        </div>

        {/* Sampling mode & parameters */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {([
            {
              mode: 'PERCENTAGE' as AutonomousSamplingMode,
              label: 'Porcentaje Diario (%)',
              desc: 'Calcula X% sobre el total de chats del día respetando mínimo y máximo.'
            },
            {
              mode: 'STATISTICAL' as AutonomousSamplingMode,
              label: 'Muestreo Estadístico (95% / 5%)',
              desc: 'Fórmula Cochran finita automática según volumen diario real.'
            },
            {
              mode: 'FIXED' as AutonomousSamplingMode,
              label: 'Cupo Fijo Diario',
              desc: 'Audita siempre una cantidad fija aleatoria por jornada.'
            }
          ]).map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setConfig({ ...config, samplingMode: opt.mode })}
              className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                config.samplingMode === opt.mode
                  ? 'bg-blue-50/70 border-brand-blue'
                  : 'bg-slate-50 border-slate-200 hover:bg-white'
              }`}
            >
              <div className="text-xs font-bold text-slate-900">{opt.label}</div>
              <div className="text-[11px] text-slate-600 leading-relaxed">{opt.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Volumen diario estimado
            </label>
            <input
              type="number"
              min={1}
              max={50000}
              value={config.estimatedDailyVolume}
              onChange={(e) =>
                setConfig({
                  ...config,
                  estimatedDailyVolume: Math.max(1, Number(e.target.value) || 1)
                })
              }
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
            />
          </div>

          {config.samplingMode === 'PERCENTAGE' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Porcentaje muestra (%)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={config.dailyPercentage}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    dailyPercentage: Math.max(1, Math.min(100, Number(e.target.value) || 1))
                  })
                }
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
              />
            </div>
          )}

          {config.samplingMode === 'FIXED' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Cupo fijo diario
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={config.fixedDailyQuota}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    fixedDailyQuota: Math.max(1, Number(e.target.value) || 1)
                  })
                }
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Mínimo diario
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={config.minDailyAudits}
              onChange={(e) =>
                setConfig({
                  ...config,
                  minDailyAudits: Math.max(1, Number(e.target.value) || 1)
                })
              }
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Máximo diario
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={config.maxDailyAudits}
              onChange={(e) =>
                setConfig({
                  ...config,
                  maxDailyAudits: Math.max(1, Number(e.target.value) || 1)
                })
              }
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Intervalo automático (min)
            </label>
            <select
              value={config.intervalMinutes}
              onChange={(e) =>
                setConfig({ ...config, intervalMinutes: Number(e.target.value) || 60 })
              }
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums outline-none focus:bg-white focus:border-brand-blue"
            >
              <option value={15}>Cada 15 min</option>
              <option value={30}>Cada 30 min</option>
              <option value={60}>Cada 60 min</option>
              <option value={120}>Cada 2 horas</option>
              <option value={240}>Cada 4 horas</option>
            </select>
          </div>
        </div>

        {/* Live Quota Summary + Switches */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <div className="text-[11px] text-slate-500">Cantidad diaria calculada</div>
              <div className="text-xl font-bold font-mono tabular-nums text-brand-blue">
                {previewQuota} chats / día
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Auditados hoy</div>
              <div className="flex items-center gap-2">
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900">
                  {auditedTodayCount}
                </div>
                {auditedTodayCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleResetTodayQueue()}
                    disabled={isResettingQueue || isRunningBatch}
                    title="Reiniciar cola de IDs auditados hoy"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 cursor-pointer"
                  >
                    <RotateCcw className={`w-3 h-3 ${isResettingQueue ? 'animate-spin' : ''}`} />
                    <span>Reiniciar</span>
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                  className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
                />
                <span>Autonomía programada activa (cron en servidor)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.stratifiedByOperator}
                  onChange={(e) =>
                    setConfig({ ...config, stratifiedByOperator: e.target.checked })
                  }
                  className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
                />
                <span>Aleatoriedad estratificada por operador (equitativa)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceReaudit}
                  onChange={(e) => setForceReaudit(e.target.checked)}
                  className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
                />
                <span>Incluir ya auditados hoy (re-auditar)</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSaveAutonomousConfig()}
              disabled={isSavingConfig}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              {isSavingConfig ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Guardar Configuración</span>
            </button>
            <button
              type="button"
              onClick={handleRunAutonomousBatch}
              disabled={isRunningBatch}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-blue hover:bg-blue-700 disabled:bg-slate-300 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              {isRunningBatch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {isRunningBatch
                  ? batchProgress && batchProgress.totalToProcess > 0
                    ? `Auditando ${batchProgress.processedCount}/${batchProgress.totalToProcess}...`
                    : 'Auditando muestra...'
                  : 'Ejecutar Muestreo Aleatorio Ahora'}
              </span>
            </button>
          </div>
        </div>

        {isRunningBatch && batchProgress && batchProgress.totalToProcess > 0 && (
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 text-brand-blue font-semibold">
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Procesando lote {batchProgress.runId} ({batchProgress.processedCount}/
                  {batchProgress.totalToProcess})
                </span>
              </span>
              {batchProgress.currentSessionId && (
                <span className="font-mono text-[11px] text-slate-600">
                  Actual: {batchProgress.currentSessionId}
                </span>
              )}
            </div>
            <div className="w-full h-2 bg-blue-100 rounded-md overflow-hidden">
              <div
                className="h-full bg-brand-blue transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((batchProgress.processedCount / batchProgress.totalToProcess) * 100)
                  )}%`
                }}
              />
            </div>
          </div>
        )}

        {/* Optional Batch JSON / Dry-run when Botmaker API credentials aren't loaded yet */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowSampleBatchBox((v) => !v)}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {showSampleBatchBox ? '▼' : '▶'} Lote de prueba / JSON externo{' '}
              {!botmakerConnected && '(recomendado mientras conectás credenciales Botmaker)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSampleBatchBox(true);
                setBatchJsonText(JSON.stringify(buildSampleDailyBatch(), null, 2));
              }}
              className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-brand-blue border border-slate-200 rounded-md cursor-pointer"
            >
              Cargar 5 ejemplos (incluye Mail)
            </button>
          </div>
          {showSampleBatchBox && (
            <div className="p-4 space-y-2 bg-white border-t border-slate-200">
              <p className="text-[11px] text-slate-500">
                Si dejás este campo vacío, el motor consultará automáticamente la API de Botmaker y los CRMs configurados en el servidor. Si pegás un arreglo JSON de chats, calculará la muestra aleatoria sobre este lote.
              </p>
              <textarea
                value={batchJsonText}
                onChange={(e) => setBatchJsonText(e.target.value)}
                placeholder='[{"sessionId":"BM-01","operadorAuditado":"Bot - Centofanti Matias","canalAuditado":"WhatsApp IN","chatTranscript":"..."}]'
                className="w-full h-36 p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono outline-none focus:bg-white focus:border-brand-blue"
              />
            </div>
          )}
        </div>

        {/* Recent Autonomous Runs */}
        {runs.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              Ejecuciones Recientes del Motor Autónomo
            </h3>
            <div className="space-y-3">
              {runs.map((run) => (
                <div
                  key={run.runId}
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <span className="font-mono text-brand-blue">{run.runId}</span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px]">
                        {run.trigger === 'scheduled' ? 'Programado' : 'Manual'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px]">
                        Motor: {run.providerUsed === 'copilot' ? 'Copilot API' : 'Gemini'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                      <span>
                        Pool: {run.totalDailyPool} · Cupo: {run.calculatedDailyQuota} · Auditados: {run.auditedCount}/{run.sampledCount}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(run.finishedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {run.sourceNote && (
                    <p className="text-[11px] text-slate-600">{run.sourceNote}</p>
                  )}

                  {run.items.length > 0 && (
                    <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg overflow-hidden">
                      {run.items.map((item) => (
                        <div
                          key={item.sessionId}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            <span className="font-mono text-[11px] text-slate-500">
                              {item.sessionId}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">
                              {item.operadorAuditado}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {item.canalAuditado}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {item.status === 'audited' ? (
                              <>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    item.dictamen?.toUpperCase().includes('REPROBADO')
                                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  }`}
                                >
                                  {item.dictamen || 'Aprobado'} ·{' '}
                                  {Math.round((item.overallScore || 0) * 100)}%
                                </span>
                                {item.audit && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenAudit(item.audit!)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    <span>Ver Dictamen</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] text-rose-700 font-medium">
                                {item.error || 'Error al auditar'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 3: KNOWLEDGE & LEARNING BACKUP (BKCP - GEMINI -> COPILOT) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <DatabaseBackup className="w-4 h-4 text-brand-blue shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                3. Backup de Conocimiento y Aprendizaje (BKCP · Gemini → Copilot)
              </h2>
              <p className="text-xs text-slate-500">
                Consolida glosario, promos, reglas de rigidez y todo lo estudiado con Gemini para transferirlo intacto a Copilot API o restaurarlo en cualquier entorno.
              </p>
            </div>
          </div>
          {serverBackupInfo.exists && serverBackupInfo.createdAt && (
            <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
              BKCP Servidor: {new Date(serverBackupInfo.createdAt).toLocaleDateString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] text-slate-500">Auditorías estudiadas</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {distilled.auditsAnalyzedCount}
            </div>
            <div className="text-[11px] text-slate-500">
              Promedio histórico: {distilled.avgHistoricalScorePct}%
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] text-slate-500">Lecciones y reglas consolidadas</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-brand-blue">
              {distilled.learnedLessons.length}
            </div>
            <div className="text-[11px] text-slate-500">
              Inyectables automáticamente en Copilot
            </div>
          </div>
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[11px] text-slate-500">Último BKCP local</div>
            <div className="text-xs font-bold font-mono text-slate-900 pt-1">
              {localBackup?.createdAt
                ? new Date(localBackup.createdAt).toLocaleString()
                : 'Aún no generado'}
            </div>
            <div className="text-[11px] text-slate-500">
              Origen: {localBackup?.sourceEngine === 'copilot' ? 'Copilot API' : 'Gemini'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCreateAndSyncBackup}
            disabled={isSyncingBackup}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            {isSyncingBackup ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>Crear y Sincronizar Backup (BKCP)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadBackupJson}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Descargar Backup (.json)</span>
          </button>

          <label className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Restaurar Backup (.json)</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                void handleRestoreBackupFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
              className="sr-only"
            />
          </label>
        </div>

        {distilled.learnedLessons.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <ListChecks className="w-4 h-4 text-brand-blue" />
              <span>Memoria de Aprendizaje Activa (transferida a Copilot / Gemini)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {distilled.learnedLessons.map((lesson, idx) => (
                <div
                  key={`${lesson.category}-${idx}`}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-900">
                      {lesson.title}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-600 shrink-0">
                      {lesson.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">{lesson.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
