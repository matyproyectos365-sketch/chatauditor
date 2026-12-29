import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AutonomousConfig,
  AutonomousRunRecord,
  ChatAudit,
  ChatAuditMetadata,
  DailyBudgetStatus,
  ExternalSystemsContext,
  KeywordRigidityConfig,
  KnowledgeBackupSnapshot,
  LlmProviderId,
  TrainingChatExample,
  TrainingVerdict
} from './types';
import { useAuth } from './contexts/AuthContext';
import { ChangePasswordDialog, ForcedPasswordChangeScreen, LoginScreen } from './components/LoginScreen';
import {
  OPERADORES_AUDITADOS,
  CANALES_AUDITADOS,
  MOTIVOS_AUDITORIA,
  EMPRESAS_AUDITORAS,
  AUDITORES,
  YES_NO_OPTIONS,
  CHURN_RISK_OPTIONS
} from './constants/formOptions';
import { AuditForm } from './components/AuditForm';
import { SentimentHeatmap } from './components/SentimentHeatmap';
import { PerformanceTrendChart } from './components/PerformanceTrendChart';
import { ExecutiveMonthlyReport, getAvailableAuditMonths } from './components/ExecutiveMonthlyReport';
import { TrendsDateRangeBar } from './components/TrendsDateRangeBar';
import { ComboOutcomeDashboard } from './components/ComboOutcomeDashboard';
import { ThemeToggle } from './components/ThemeToggle';
import { CriticalErrorsSummary } from './components/CriticalErrorsSummary';
import { OperatorRanking } from './components/OperatorRanking';
import { GlossaryManager, DEFAULT_GLOSSARY, DEFAULT_PROMOS } from './components/GlossaryManager';
import { GlossaryInconsistencyCard } from './components/GlossaryInconsistencyCard';
import { SystemIntegrationsPanel } from './components/SystemIntegrationsPanel';
import { SystemCrossCheckCard } from './components/SystemCrossCheckCard';
import { QARetentionReportCard } from './components/QARetentionReportCard';
import { AutonomousEnginePanel } from './components/AutonomousEnginePanel';
import { SelfTrainingPanel } from './components/SelfTrainingPanel';
import { UserManagementPanel } from './components/UserManagementPanel';
import { ROLE_LABELS } from './auth/roles';
import {
  distillLearnedInsightsFromAudits,
  loadKnowledgeBackupFromLocal,
  saveKnowledgeBackupToLocal
} from './utils/knowledgeBackup';
import {
  loadTrainingExamples,
  mergeTrainingExamples,
  saveTrainingExamples
} from './utils/trainingExamples';
import { computeCriterionCorrections, criterionLabel, extractCriteriaStatuses } from './utils/learningFeedback';
import { LearningSubmitDialog } from './components/LearningSubmitDialog';
import {
  computeEffectiveBudgetStatus,
  loadSavedMaxDailyBudgetUsd,
  recordLocalAiUsage,
  saveMaxDailyBudgetUsd,
  syncLocalDailySpendFromDb
} from './utils/budgetMonitor';
import {
  detectChannelFromTranscript,
  detectOperatorFromTranscript,
  extractEmailTextFromEml,
  isRawEmlContent,
  parseChatTranscript
} from './utils/chatParser';
import {
  DEFAULT_KEYWORD_RIGIDITY,
  sanitizeKeywordRigidityConfig,
  applyQualityFlexibilityAndScoring,
  analyzeTextAgainstKeywords
} from './utils/rigidityScoring';
import {
  MessageSquareText,
  Send,
  Loader2,
  AlertCircle,
  Clock,
  User,
  Headphones,
  Bot,
  ShieldAlert,
  Upload,
  FileImage,
  FileText,
  X,
  ClipboardEdit,
  FileDown,
  Check,
  Eye,
  BellRing,
  Search,
  BookOpenCheck,
  KeyRound,
  LogOut,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { exportChatAuditPDF } from './utils/pdfExport';
import {
  loadMonthlyChurnOverrides,
  loadStoredAudits,
  replaceMonthlyChurnOverridesCache,
  replaceStoredAuditsCache,
  saveAuditToStorage,
  auditEntryId,
  resolveEntryIdAgainst,
  StoredAuditSummary
} from './utils/auditStorage';
import { syncAuditsToDb, onPendingAuditsChange, pendingAuditCount } from './utils/auditSync';
import { apiFetch } from './lib/apiFetch';

const renderChatContent = (text: string, highlightQuery?: string) => {
  const regex = /([xX\s-]{4,})/g;

  const processTextWithHighlight = (str: string, key: string | number) => {
    if (!highlightQuery || !highlightQuery.trim()) {
      return <span key={key}>{str}</span>;
    }
    const q = highlightQuery.trim();
    const escaped = q.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const subParts = str.split(new RegExp(`(${escaped})`, 'gi'));
    if (subParts.length === 1) return <span key={key}>{str}</span>;

    return (
      <span key={key}>
        {subParts.map((sp, idx) => {
          if (sp.toLowerCase() === q.toLowerCase()) {
            return (
              <mark key={idx} className="bg-amber-200 text-amber-950 font-semibold px-1 rounded">
                {sp}
              </mark>
            );
          }
          return sp;
        })}
      </span>
    );
  };

  const parts = text.split(regex);
  if (parts.length === 1) return processTextWithHighlight(text, 'single');

  return parts.map((part, i) => {
    if (part.toLowerCase().match(/^[x\s-]+$/) && part.replace(/[-\s]/g, '').length >= 3) {
      return (
        <span
          key={i}
          className="inline-flex items-center gap-1 mx-1 px-1.5 py-0.5 bg-amber-50 rounded border border-amber-200 text-amber-900 font-mono text-[11px] font-semibold"
          title="Dato confidencial de pago omitido por seguridad"
        >
          <ShieldAlert className="w-3 h-3 text-amber-700" />
          [Tarjeta Omitida]
        </span>
      );
    }
    return processTextWithHighlight(part, i);
  });
};

const createBlankAudit = (meta: ChatAuditMetadata): ChatAudit => ({
  ...meta,
  tuvoCritico: meta.tuvoCritico || 'No',
  figuraEnSistemas: meta.figuraEnSistemas || 'Sí',
  riesgoChurn: meta.riesgoChurn || 'Bajo',
  clientePerdido: Boolean(meta.clientePerdido),
  errorCritico: {
    resolucion: { status: 'Correcto', observacion: '' },
    registroEnSistemas: { status: 'Correcto', observacion: '' },
    gestionRelacionada: { status: 'N/A', observacion: '' }
  },
  errorNoCritico: {
    saludoInicial: { status: 'Correcto', observacion: '' },
    resumen: { status: 'Correcto', observacion: '' },
    despedida: { status: 'Correcto', observacion: '' },
    sla: { status: 'Correcto', observacion: '' }
  },
  profesionalismo: {
    predisposicion: { status: 'Correcto', observacion: '' },
    manejoDeTransaccion: { status: 'Correcto', observacion: '' },
    maltratoAlCliente: { status: 'Correcto', observacion: '' },
    cordialidad: { status: 'Correcto', observacion: '' },
    ortografia: { status: 'Correcto', observacion: '' },
    incitaALaBaja: { status: 'Correcto', observacion: '' }
  },
  conocimientoProcesos: {
    informacionPlazosFacturacion: { status: 'Correcto', observacion: '' },
    gestionDeRetencion: { status: 'Correcto', observacion: '' },
    gestionDeResolucion: { status: 'Correcto', observacion: '' }
  },
  conocimientoProducto: {
    informacionDeProducto: { status: 'Correcto', observacion: '' },
    precioDeProducto: { status: 'Correcto', observacion: '' }
  },
  conocimientoSistemas: {
    webcall: { status: 'Correcto', observacion: '' },
    crm: { status: 'Correcto', observacion: '' },
    whatsapp: { status: 'Correcto', observacion: '' },
    intranet: { status: 'Correcto', observacion: '' }
  },
  overallScore: 1.0
});

const KEYWORD_RIGIDITY_STORAGE_KEY = 'auditia_keyword_rigidity_v1';
const LLM_PROVIDER_STORAGE_KEY = 'auditia_llm_provider_v1';
const LLM_FALLBACK_STORAGE_KEY = 'auditia_llm_fallback_v1';
const INJECT_LEARNED_BACKUP_KEY = 'auditia_inject_learned_backup_v1';

const loadInitialKeywordRigidity = (): KeywordRigidityConfig => {
  try {
    const raw = localStorage.getItem(KEYWORD_RIGIDITY_STORAGE_KEY);
    if (!raw) return DEFAULT_KEYWORD_RIGIDITY;
    return sanitizeKeywordRigidityConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_KEYWORD_RIGIDITY;
  }
};

const loadInitialProvider = (): LlmProviderId => {
  try {
    return localStorage.getItem(LLM_PROVIDER_STORAGE_KEY) === 'copilot' ? 'copilot' : 'gemini';
  } catch {
    return 'gemini';
  }
};

const loadInitialBoolean = (key: string, defaultValue: boolean): boolean => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return defaultValue;
    return raw === 'true';
  } catch {
    return defaultValue;
  }
};

export default function App() {
  const { user: sessionUser, authError, signOut, authFetch, can, role } = useAuth();
  // Con contraseña temporal no se carga nada de la app hasta que elija una propia.
  const user = sessionUser && !sessionUser.mustChangePassword ? sessionUser : null;
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  // Datos de la Gestión BO: plegado por defecto (la IA los completa desde el chat).
  const [showMetaForm, setShowMetaForm] = useState(false);
  // Auditorías que todavía no se pudieron guardar en la base (se reintentan solas).
  const [pendingDbAudits, setPendingDbAudits] = useState(pendingAuditCount());
  useEffect(() => onPendingAuditsChange(setPendingDbAudits), []);
  const [activeTab, setActiveTab] = useState<
    'AUDIT' | 'RANKING' | 'CRITICAL_ERRORS' | 'TRENDS' | 'SELF_TRAINING' | 'AUTONOMOUS' | 'USERS'
  >('RANKING');
  // Pestañas según permisos del rol: si la actual no está permitida, ir a la primera que sí.
  const tabAllowed = (tab: typeof activeTab): boolean => {
    switch (tab) {
      case 'AUDIT':
        return can('auditar');
      case 'SELF_TRAINING':
        return can('entrenar');
      case 'AUTONOMOUS':
        return can('motor');
      case 'USERS':
        return can('usuarios');
      default:
        return can('ver');
    }
  };
  useEffect(() => {
    if (!role || tabAllowed(activeTab)) return;
    const fallback = (['RANKING', 'AUDIT', 'CRITICAL_ERRORS', 'TRENDS'] as const).find((t) => tabAllowed(t));
    if (fallback) setActiveTab(fallback);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, role]);
  const [storageVersion, setStorageVersion] = useState(0);
  const [trendsRange, setTrendsRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [chatText, setChatText] = useState('');
  const [glossaryText, setGlossaryText] = useState(DEFAULT_GLOSSARY);
  const [promosText, setPromosText] = useState(DEFAULT_PROMOS);
  const [keywordRigidity, setKeywordRigidity] = useState<KeywordRigidityConfig>(loadInitialKeywordRigidity);
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>(loadInitialProvider);
  const [fallbackToGemini, setFallbackToGemini] = useState<boolean>(() =>
    loadInitialBoolean(LLM_FALLBACK_STORAGE_KEY, true)
  );
  const [injectLearnedBackup, setInjectLearnedBackup] = useState<boolean>(() =>
    loadInitialBoolean(INJECT_LEARNED_BACKUP_KEY, true)
  );
  const [trainingExamples, setTrainingExamples] = useState<TrainingChatExample[]>(loadTrainingExamples);
  const [trainingDraftPreload, setTrainingDraftPreload] =
    useState<Partial<TrainingChatExample> | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedImagePreview, setUploadedImagePreview] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState<'TEXT' | 'FILE' | 'IMAGE' | 'PDF'>('TEXT');
  const [externalContext, setExternalContext] = useState<ExternalSystemsContext | null>(null);
  const [autoFetchIntegrations, setAutoFetchIntegrations] = useState(true);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditStage, setAuditStage] = useState('');
  const [auditResult, setAuditResult] = useState<ChatAudit | null>(null);
  const baseAuditRef = useRef<ChatAudit | null>(null);
  // Resultado tal como lo devolvió la IA, antes de que el auditor lo corrija (para aprender de las correcciones).
  const aiOriginalAuditRef = useRef<ChatAudit | null>(null);
  const [learningDialogOpen, setLearningDialogOpen] = useState(false);
  const [learningNotice, setLearningNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfDownload, setPdfDownload] = useState<{ filename: string; blobUrl: string } | null>(null);
  const [pdfJustDownloaded, setPdfJustDownloaded] = useState(false);
  const [showPdfPreview, setShowPdfPreview] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [dismissedSensitiveSig, setDismissedSensitiveSig] = useState<string>('');
  const [maxDailyBudgetUsd, setMaxDailyBudgetUsd] = useState<number>(() =>
    loadSavedMaxDailyBudgetUsd(5)
  );
  const [serverBudgetStatus, setServerBudgetStatus] = useState<DailyBudgetStatus | null>(null);
  const [budgetVersion, setBudgetVersion] = useState(0);
  const [dismissedBudgetBannerKey, setDismissedBudgetBannerKey] = useState('');
  const [dbAutonomousRuns, setDbAutonomousRuns] = useState<AutonomousRunRecord[] | undefined>(
    undefined
  );
  const [dbAutonomousConfig, setDbAutonomousConfig] = useState<AutonomousConfig | null>(null);
  const [dbLatestBackup, setDbLatestBackup] = useState<KnowledgeBackupSnapshot | null>(null);
  const bootstrappedUidRef = useRef<string | null>(null);
  const skipNextSettingsSyncRef = useRef<boolean>(false);
  const userChangedChannelRef = useRef<boolean>(false);
  const hasMountedAutoSyncRef = useRef<boolean>(false);

  const budgetStatus = useMemo(() => {
    void budgetVersion;
    void storageVersion;
    return computeEffectiveBudgetStatus(maxDailyBudgetUsd, serverBudgetStatus);
  }, [maxDailyBudgetUsd, serverBudgetStatus, budgetVersion, storageVersion]);

  useEffect(() => {
    // Las rutas /api exigen sesión: sincronizar solo cuando hay usuario.
    if (!user) return;
    let active = true;
    const syncInitialBudget = async () => {
      try {
        const res = await apiFetch('/api/budget/status');
        if (res.ok && active) {
          const data = (await res.json()) as DailyBudgetStatus;
          setServerBudgetStatus(data);
        }
      } catch {
        // ignore initial fetch errors
      }
    };
    const syncInitialTraining = async () => {
      try {
        const res = await apiFetch('/api/training-examples');
        if (!res.ok || !active) return;
        const data = await res.json();
        const serverList = Array.isArray(data?.examples)
          ? (data.examples as TrainingChatExample[])
          : [];
        const localList = loadTrainingExamples();
        const merged = mergeTrainingExamples(localList, serverList);
        if (merged.length > 0 && active) {
          saveTrainingExamples(merged);
          setTrainingExamples(merged);
          if (localList.length > serverList.length) {
            void apiFetch('/api/training-examples', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ examples: merged })
            }).catch(() => null);
          }
        }
      } catch {
        // ignore initial sync errors
      }
    };
    void syncInitialBudget();
    void syncInitialTraining();
    return () => {
      active = false;
    };
  }, [user?.uid]);

  useEffect(() => {
    if (!user) {
      bootstrappedUidRef.current = null;
      return;
    }
    if (bootstrappedUidRef.current === user.uid) return;
    let active = true;

    const bootstrapFromDatabase = async () => {
      try {
        const res = await authFetch('/api/db/bootstrap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audits: loadStoredAudits(),
            trainingExamples: loadTrainingExamples(),
            settings: {
              glossaryText,
              promosText,
              keywordRigidity,
              llmProvider,
              fallbackToGemini,
              injectLearnedBackup,
              maxDailyBudgetUsd
            },
            churnOverrides: loadMonthlyChurnOverrides(),
            latestBackup: loadKnowledgeBackupFromLocal()
          })
        });
        if (!res.ok || !active) return;
        const data = await res.json();
        bootstrappedUidRef.current = user.uid;

        // Lo que tiene la base manda, aunque esté vacío (antes se mostraban datos de ejemplo).
        if (Array.isArray(data.audits)) {
          replaceStoredAuditsCache(data.audits as StoredAuditSummary[]);
          setStorageVersion((v) => v + 1);
        }

        if (Array.isArray(data.trainingExamples) && data.trainingExamples.length > 0) {
          saveTrainingExamples(data.trainingExamples as TrainingChatExample[]);
          setTrainingExamples(data.trainingExamples as TrainingChatExample[]);
        }

        if (data.settings && typeof data.settings === 'object') {
          skipNextSettingsSyncRef.current = true;
          const s = data.settings;
          if (typeof s.glossaryText === 'string' && s.glossaryText.trim()) {
            setGlossaryText(s.glossaryText);
          }
          if (typeof s.promosText === 'string' && s.promosText.trim()) {
            setPromosText(s.promosText);
          }
          if (s.keywordRigidity) {
            const sanitized = sanitizeKeywordRigidityConfig(s.keywordRigidity);
            setKeywordRigidity(sanitized);
            try {
              localStorage.setItem(KEYWORD_RIGIDITY_STORAGE_KEY, JSON.stringify(sanitized));
            } catch {
              // ignore storage errors
            }
          }
          if (s.llmProvider === 'copilot' || s.llmProvider === 'gemini') {
            setLlmProvider(s.llmProvider);
            try {
              localStorage.setItem(LLM_PROVIDER_STORAGE_KEY, s.llmProvider);
            } catch {
              // ignore
            }
          }
          if (typeof s.fallbackToGemini === 'boolean') {
            setFallbackToGemini(s.fallbackToGemini);
            try {
              localStorage.setItem(LLM_FALLBACK_STORAGE_KEY, String(s.fallbackToGemini));
            } catch {
              // ignore
            }
          }
          if (typeof s.injectLearnedBackup === 'boolean') {
            setInjectLearnedBackup(s.injectLearnedBackup);
            try {
              localStorage.setItem(INJECT_LEARNED_BACKUP_KEY, String(s.injectLearnedBackup));
            } catch {
              // ignore
            }
          }
          if (typeof s.maxDailyBudgetUsd === 'number' && s.maxDailyBudgetUsd > 0) {
            const safeBudget = saveMaxDailyBudgetUsd(s.maxDailyBudgetUsd);
            setMaxDailyBudgetUsd(safeBudget);
          }
          if (s.autonomousConfig && typeof s.autonomousConfig === 'object') {
            setDbAutonomousConfig(s.autonomousConfig as AutonomousConfig);
          }
        }

        if (data.churnOverrides && typeof data.churnOverrides === 'object' && Object.keys(data.churnOverrides).length > 0) {
          replaceMonthlyChurnOverridesCache(data.churnOverrides);
          setStorageVersion((v) => v + 1);
        }

        if (data.latestBackup && typeof data.latestBackup === 'object') {
          saveKnowledgeBackupToLocal(data.latestBackup as KnowledgeBackupSnapshot);
          setDbLatestBackup(data.latestBackup as KnowledgeBackupSnapshot);
        }

        if (Array.isArray(data.autonomousRuns)) {
          setDbAutonomousRuns(data.autonomousRuns as AutonomousRunRecord[]);
        }

        if (data.dailySpend && typeof data.dailySpend === 'object') {
          syncLocalDailySpendFromDb(data.dailySpend);
          setBudgetVersion((v) => v + 1);
        }
      } catch {
        // silent fallback to local cache if offline
      }
    };

    void bootstrapFromDatabase();
    return () => {
      active = false;
    };
  }, [user, authFetch]);

  // Persist workspace settings changes to database when signed in
  useEffect(() => {
    if (!user || bootstrappedUidRef.current !== user.uid) return;
    if (skipNextSettingsSyncRef.current) {
      skipNextSettingsSyncRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void authFetch('/api/db/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          glossaryText,
          promosText,
          keywordRigidity,
          llmProvider,
          fallbackToGemini,
          injectLearnedBackup,
          maxDailyBudgetUsd
        })
      }).catch(() => null);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    user,
    authFetch,
    glossaryText,
    promosText,
    keywordRigidity,
    llmProvider,
    fallbackToGemini,
    injectLearnedBackup,
    maxDailyBudgetUsd
  ]);

  // Keep backend autonomous scheduler synchronized with active glossary, promos, rules, provider & training cases
  useEffect(() => {
    if (!hasMountedAutoSyncRef.current) {
      hasMountedAutoSyncRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      void apiFetch('/api/autonomous/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: {
            provider: llmProvider,
            fallbackToGemini,
            injectLearnedBackup,
            maxDailyBudgetUsd
          },
          customGlossaryText: glossaryText,
          customPromosText: promosText,
          keywordRules: keywordRigidity,
          learnedLessons: distillLearnedInsightsFromAudits().learnedLessons,
          trainingExamples: trainingExamples.filter((ex) => ex.active)
        })
      }).catch(() => null);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    glossaryText,
    promosText,
    keywordRigidity,
    llmProvider,
    fallbackToGemini,
    injectLearnedBackup,
    maxDailyBudgetUsd,
    trainingExamples
  ]);

  // Persist monthly churn override updates emitted by AuditForm / ExecutiveMonthlyReport
  useEffect(() => {
    const handler = (event: Event) => {
      if (!user) return;
      const detail = (event as CustomEvent)?.detail;
      if (!detail || typeof detail.monthKey !== 'string') return;
      void authFetch('/api/db/churn-overrides', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthKey: detail.monthKey,
          clientesEnElMes: Number(detail.clientesEnElMes) || 0,
          clientesPerdidosMes: Number(detail.clientesPerdidosMes) || 0
        })
      }).catch(() => null);
    };
    window.addEventListener('auditia:churn-override-updated', handler);
    return () => window.removeEventListener('auditia:churn-override-updated', handler);
  }, [user, authFetch]);

  useEffect(() => {
    return () => {
      if (pdfDownload?.blobUrl) {
        URL.revokeObjectURL(pdfDownload.blobUrl);
      }
    };
  }, [pdfDownload]);

  useEffect(() => {
    if (!auditResult) return;
    const updatedList = saveAuditToStorage(auditResult);
    setStorageVersion((v) => v + 1);

    if (!user) return;
    const entryId = resolveEntryIdAgainst(updatedList, auditResult);
    const savedEntry = updatedList.find((item) => item.id === entryId);
    if (!savedEntry) return;

    const timer = window.setTimeout(() => {
      // Con reintentos: si falla queda en cola y se avisa en pantalla.
      void syncAuditsToDb(authFetch, [savedEntry]);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [auditResult, user, authFetch]);


  // Si la base devolvió la auditoría sin el texto del chat, se trae completa antes de abrirla.
  const loadFullStoredAudit = async (audit: ChatAudit): Promise<ChatAudit> => {
    if (audit.transcribedText || !user) return audit;
    const legacy = `${audit.operadorAuditado}|${audit.fechaConversacion}|${audit.horaConversacion}|${audit.dniCliente || 'sin-dni'}`;
    const ids = Array.from(new Set([audit.storedId, auditEntryId(audit), legacy].filter(Boolean) as string[]));
    for (const id of ids) {
      try {
        const res = await authFetch(`/api/db/audits/${encodeURIComponent(id)}`);
        if (!res.ok) continue;
        const data = await res.json();
        const full = data?.audit?.fullAudit as ChatAudit | undefined;
        if (full) return full;
      } catch {
        // se prueba el siguiente
      }
    }
    return audit;
  };
  const openStoredAudit = async (audit: ChatAudit) => {
    const full = await loadFullStoredAudit(audit);
    baseAuditRef.current = JSON.parse(JSON.stringify(full));
    aiOriginalAuditRef.current = null;
    setAuditResult(full);
    setActiveTab('AUDIT');
  };

  const handleMaxDailyBudgetChange = (nextAmount: number) => {
    const safe = saveMaxDailyBudgetUsd(nextAmount);
    setMaxDailyBudgetUsd(safe);
    setBudgetVersion((v) => v + 1);
  };

  const handleProviderChange = (nextProvider: LlmProviderId) => {
    setLlmProvider(nextProvider);
    try {
      localStorage.setItem(LLM_PROVIDER_STORAGE_KEY, nextProvider);
    } catch {
      // ignore storage errors
    }
  };

  const handleFallbackChange = (val: boolean) => {
    setFallbackToGemini(val);
    try {
      localStorage.setItem(LLM_FALLBACK_STORAGE_KEY, String(val));
    } catch {
      // ignore storage errors
    }
  };

  const handleInjectBackupChange = (val: boolean) => {
    setInjectLearnedBackup(val);
    try {
      localStorage.setItem(INJECT_LEARNED_BACKUP_KEY, String(val));
    } catch {
      // ignore storage errors
    }
  };

  const handleTrainingExamplesChange = (next: TrainingChatExample[]) => {
    const saved = saveTrainingExamples(next);
    setTrainingExamples(saved);
    setStorageVersion((v) => v + 1);
    void apiFetch('/api/training-examples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ examples: saved })
    }).catch(() => null);
    if (user) {
      void authFetch('/api/db/training-examples', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examples: saved })
      }).catch(() => null);
    }
  };

  const pendingCorrectionsCount = auditResult
    ? computeCriterionCorrections(aiOriginalAuditRef.current, auditResult).length
    : 0;

  const handleSendAuditToTraining = () => {
    if (!auditResult) return;
    // Flujo principal: la auditoría tiene la respuesta original de la IA guardada en el
    // servidor, así que se envían las correcciones por criterio a Calidad.
    if (aiOriginalAuditRef.current?.auditRef && can('auditar')) {
      setLearningNotice(null);
      setLearningDialogOpen(true);
      return;
    }
    if (!can('entrenar')) {
      setLearningNotice(
        'Esta auditoría no tiene guardada la respuesta original de la IA (o no hay base de datos), así que no se puede enviar a aprendizaje.'
      );
      return;
    }
    const isPec =
      auditResult.tuvoCritico === 'Sí' ||
      auditResult.qaReport?.dictamenFinal?.toLowerCase().includes('pec');
    const suggestedVerdict: TrainingVerdict = isPec
      ? 'REPROBADO_PEC'
      : auditResult.overallScore >= 0.99
        ? 'APROBADO_OK'
        : 'CON_MEJORAS_OM';

    const aiOriginal = aiOriginalAuditRef.current;
    const corrections = computeCriterionCorrections(aiOriginal, auditResult);
    const correctionLines = corrections.map(
      (c) =>
        `${c.label}: la IA marcó "${c.aiStatus}", corresponde "${c.humanStatus}"` +
        (c.humanNote ? ` (${c.humanNote})` : '')
    );
    // Ya no se pre-carga el texto que escribió la propia IA (fortalezas/debilidades):
    // la IA no debe aprender de sus propias respuestas. Solo van las correcciones humanas.
    const okLines = '';
    const notOkLines = correctionLines.length ? `Correcciones del auditor: ${correctionLines.join('; ')}` : '';

    setTrainingDraftPreload({
      title: `Auditoría ${auditResult.operadorAuditado || 'Operador'} (${auditResult.fechaConversacion || ''})`.trim(),
      canalAuditado: auditResult.canalAuditado || CANALES_AUDITADOS[0],
      verdict: suggestedVerdict,
      chatTranscript: auditResult.transcribedText || chatText || '',
      whatIsOk: okLines,
      whatIsNotOk: notOkLines,
      sourceType: auditResult.sourceType || 'TEXT',
      aiCriteria: aiOriginal ? extractCriteriaStatuses(aiOriginal) : undefined,
      humanCriteria: extractCriteriaStatuses(auditResult),
      corrections: corrections.length ? corrections : undefined
    });
    setActiveTab('SELF_TRAINING');
  };

  const handleKeywordConfigChange = (nextConfig: KeywordRigidityConfig) => {
    const sanitized = sanitizeKeywordRigidityConfig(nextConfig);
    setKeywordRigidity(sanitized);
    try {
      localStorage.setItem(KEYWORD_RIGIDITY_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // ignore storage quota errors
    }

    const baseline = baseAuditRef.current || auditResult;
    if (baseline) {
      const cloned: ChatAudit = JSON.parse(JSON.stringify(baseline));
      applyQualityFlexibilityAndScoring(cloned, sanitized);
      setAuditResult(cloned);
    }
  };

  const handleManualAuditUpdate = (updated: ChatAudit) => {
    baseAuditRef.current = JSON.parse(JSON.stringify(updated));
    setAuditResult(updated);
  };

  const availableTrendsMonths = useMemo(() => {
    void storageVersion;
    return getAvailableAuditMonths(auditResult);
  }, [auditResult, storageVersion]);

  const liveSensitiveAlerts = useMemo(() => {
    if (keywordRigidity.notifyOnSensitiveTopics === false) return [];
    const liveText = chatText.trim() || externalContext?.botmaker?.transcript || '';
    if (!liveText) return [];
    return analyzeTextAgainstKeywords(liveText, keywordRigidity).sensitiveAlertMatches;
  }, [chatText, externalContext, keywordRigidity]);

  const liveSensitiveSig = liveSensitiveAlerts.join('|');
  useEffect(() => {
    if (!liveSensitiveSig) {
      setDismissedSensitiveSig('');
    }
  }, [liveSensitiveSig]);

  const [metadata, setMetadata] = useState<ChatAuditMetadata>({
    operadorAuditado: OPERADORES_AUDITADOS[0],
    fechaConversacion: new Date().toISOString().split('T')[0],
    horaConversacion: '10:15',
    linkConversacion: '',
    canalAuditado: CANALES_AUDITADOS[0],
    motivoAuditoria: MOTIVOS_AUDITORIA[0],
    empresaAuditora: EMPRESAS_AUDITORAS[0],
    auditor: AUDITORES[0],
    dniCliente: '',
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Bajo',
    clientePerdido: false
  });

  const [chatFilter, setChatFilter] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState<'TODOS' | 'Operador' | 'Cliente' | 'Bot'>('TODOS');

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve((reader.result as string).split(',')[1]);
      reader.onerror = (err) => reject(err);
    });

  const handleFileSelect = async (file: File | null) => {
    if (!file) return;
    setError(null);

    const lower = file.name.toLowerCase();
    const isPdfFile =
      file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isEmlFile = lower.endsWith('.eml') || file.type === 'message/rfc822';

    if (isPdfFile) {
      if (file.size > 18 * 1024 * 1024) {
        setError('El archivo PDF supera el límite permitido de 18 MB.');
        return;
      }
      setUploadedFile(file);
      setUploadedImagePreview(null);
      setSourceType('PDF');
      if (lower.includes('mail') || lower.includes('correo')) {
        setMetadata((prev) => ({ ...prev, canalAuditado: 'Mail' }));
      }
    } else if (file.type.startsWith('image/')) {
      setUploadedFile(file);
      setSourceType('IMAGE');
      const reader = new FileReader();
      reader.onload = (e) => setUploadedImagePreview(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setUploadedFile(file);
      setUploadedImagePreview(null);
      setSourceType('FILE');
      const rawText = await file.text();
      const decoded =
        isEmlFile || isRawEmlContent(rawText)
          ? extractEmailTextFromEml(rawText)
          : rawText;
      setChatText(decoded);
      const detectedChannel = detectChannelFromTranscript(decoded, file.name);
      if (detectedChannel && (CANALES_AUDITADOS as readonly string[]).includes(detectedChannel)) {
        setMetadata((prev) => ({ ...prev, canalAuditado: detectedChannel }));
      }
    }
  };

  const clearUploadedFile = () => {
    setUploadedFile(null);
    setUploadedImagePreview(null);
    setSourceType('TEXT');
  };

  const isPdfUploaded =
    uploadedFile !== null &&
    (uploadedFile.type === 'application/pdf' ||
      uploadedFile.name.toLowerCase().endsWith('.pdf'));
  const isImageUploaded =
    uploadedFile !== null && uploadedFile.type.startsWith('image/');
  const canAudit = Boolean(
    chatText.trim() ||
      isPdfUploaded ||
      isImageUploaded ||
      externalContext?.botmaker?.transcript
  );

  const handleAudit = async () => {
    if (!canAudit) return;

    setIsAuditing(true);
    setAuditStage('Iniciando auditoría con IA...');
    setError(null);

    try {
      let documentData: string | undefined;
      let documentMimeType: string | undefined;

      if ((isImageUploaded || isPdfUploaded) && uploadedFile) {
        documentData = await fileToBase64(uploadedFile);
        documentMimeType = isPdfUploaded ? 'application/pdf' : uploadedFile.type;
      }

      const learnedLessons = injectLearnedBackup
        ? distillLearnedInsightsFromAudits().learnedLessons
        : [];

      const payload = JSON.stringify({
        chatTranscript: chatText.trim() || undefined,
        documentData,
        documentMimeType,
        metadata,
        customGlossaryText: glossaryText,
        customPromosText: promosText,
        keywordRules: keywordRigidity,
        externalContext: externalContext || undefined,
        autoFetchIntegrations,
        preferredProvider: llmProvider,
        fallbackToGemini,
        learnedLessons,
        trainingExamples: injectLearnedBackup
          ? trainingExamples.filter((ex) => ex.active)
          : []
      });

      const isRetryableHttpStatus = (status: number) =>
        status === 502 || status === 503 || status === 504;

      const makeCapacityError = (status: number, message: string) => {
        const err: Error & { statusCode?: number; retryable?: boolean } = new Error(message);
        err.statusCode = status;
        err.retryable = isRetryableHttpStatus(status);
        return err;
      };

      const sleepWithBackoffStatus = async (totalDelayMs: number, prefix: string) => {
        let remaining = totalDelayMs;
        while (remaining > 0) {
          const secs = Math.max(1, Math.ceil(remaining / 1000));
          setAuditStage(`${prefix} Reintentando en ${secs}s...`);
          const step = Math.min(1000, remaining);
          await new Promise((resolve) => setTimeout(resolve, step));
          remaining -= step;
        }
      };

      const fetchJsonWithTimeout = async (url: string, init: RequestInit, timeoutMs = 25000) => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await apiFetch(url, {
            ...init,
            headers: {
              Accept: 'application/json',
              ...(init.headers || {})
            },
            signal: controller.signal
          });
          const rawBody = await response.text();
          let parsedBody: any = null;
          try {
            parsedBody = rawBody ? JSON.parse(rawBody) : null;
          } catch {
            parsedBody = null;
          }
          return { response, rawBody, parsedBody };
        } catch (err: any) {
          if (err?.name === 'AbortError') {
            throw makeCapacityError(
              504,
              'Tiempo de espera agotado (504) al comunicarse con el servidor.'
            );
          }
          throw makeCapacityError(
            503,
            'No se pudo conectar temporalmente con el servidor (503).'
          );
        } finally {
          window.clearTimeout(timeoutId);
        }
      };

      const executeSingleAuditAttempt = async (): Promise<ChatAudit> => {
        const startAttempt = await fetchJsonWithTimeout(
          '/api/audit/start',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload
          },
          25000
        );

        // Fallback to synchronous /api/audit if backend process hasn't picked up the async route yet
        if (startAttempt.response.status === 404) {
          const syncAttempt = await fetchJsonWithTimeout(
            '/api/audit',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: payload
            },
            65000
          );

          const isNonJsonSync =
            !syncAttempt.parsedBody || typeof syncAttempt.parsedBody !== 'object';
          if (isRetryableHttpStatus(syncAttempt.response.status) || (syncAttempt.response.ok && isNonJsonSync)) {
            throw makeCapacityError(
              syncAttempt.response.status === 504 ? 504 : 503,
              syncAttempt.parsedBody?.error ||
                (syncAttempt.response.status === 504
                  ? 'La auditoría excedió el tiempo de espera del modelo (504).'
                  : 'El servidor está experimentando alta demanda (503).')
            );
          }
          if (!syncAttempt.response.ok) {
            throw makeCapacityError(
              syncAttempt.response.status,
              syncAttempt.parsedBody?.error || 'Error al auditar el chat.'
            );
          }
          if (isNonJsonSync) {
            throw makeCapacityError(
              503,
              'El servidor devolvió una respuesta temporal no válida.'
            );
          }
          return syncAttempt.parsedBody as ChatAudit;
        }

        const isNonJsonStart =
          !startAttempt.parsedBody || typeof startAttempt.parsedBody !== 'object';
        if (isRetryableHttpStatus(startAttempt.response.status) || isNonJsonStart) {
          throw makeCapacityError(
            startAttempt.response.status === 504 ? 504 : 503,
            startAttempt.parsedBody?.error ||
              (startAttempt.response.status === 504
                ? 'Tiempo de espera agotado al iniciar la auditoría (504).'
                : 'Servidor temporalmente ocupado al iniciar la auditoría (503).')
          );
        }

        if (!startAttempt.response.ok) {
          throw makeCapacityError(
            startAttempt.response.status,
            startAttempt.parsedBody?.error || 'No se pudo iniciar la auditoría.'
          );
        }

        const jobId = startAttempt.parsedBody?.jobId;
        if (!jobId) {
          throw makeCapacityError(
            503,
            'No se recibió identificador de auditoría del servidor.'
          );
        }

        if (startAttempt.parsedBody?.stage) {
          setAuditStage(startAttempt.parsedBody.stage);
        }

        const pollStartedAt = Date.now();
        const maxPollWaitMs = 150000;
        let pollBackoffMs = 1200;
        let consecutiveNetworkHiccups = 0;

        while (Date.now() - pollStartedAt < maxPollWaitMs) {
          await new Promise((resolve) => setTimeout(resolve, pollBackoffMs));

          let pollAttempt;
          try {
            pollAttempt = await fetchJsonWithTimeout(
              `/api/audit/status/${encodeURIComponent(jobId)}`,
              { method: 'GET' },
              15000
            );
          } catch (pollErr: any) {
            consecutiveNetworkHiccups++;
            pollBackoffMs = Math.min(5000, Math.round(pollBackoffMs * 1.5));
            if (consecutiveNetworkHiccups >= 4) {
              throw pollErr;
            }
            continue;
          }

          const { response, parsedBody } = pollAttempt;
          const isNonJsonPoll = !parsedBody || typeof parsedBody !== 'object';

          if (isRetryableHttpStatus(response.status) || isNonJsonPoll) {
            consecutiveNetworkHiccups++;
            pollBackoffMs = Math.min(5000, Math.round(pollBackoffMs * 1.5));
            if (consecutiveNetworkHiccups >= 4) {
              throw makeCapacityError(
                response.status === 504 ? 504 : 503,
                'El servidor está bajo alta carga al consultar el progreso de la auditoría.'
              );
            }
            continue;
          }

          consecutiveNetworkHiccups = 0;
          pollBackoffMs = 1200;

          if (!response.ok) {
            throw makeCapacityError(
              response.status,
              parsedBody.error || 'Error al consultar el estado de la auditoría.'
            );
          }

          if (parsedBody.stage) {
            setAuditStage(parsedBody.stage);
          }

          if (parsedBody.status === 'completed' && parsedBody.result) {
            return parsedBody.result as ChatAudit;
          }

          if (parsedBody.status === 'failed') {
            const errStatus = Number(parsedBody.errorStatus) || 503;
            throw makeCapacityError(
              errStatus,
              parsedBody.error ||
                (errStatus === 504
                  ? 'La auditoría excedió el tiempo de espera del modelo (504).'
                  : 'El modelo de IA está experimentando alta demanda temporal (503).')
            );
          }
        }

        throw makeCapacityError(
          504,
          'La auditoría superó el tiempo máximo de espera (504).'
        );
      };

      const MAX_EXPONENTIAL_ATTEMPTS = 4;
      const BASE_BACKOFF_MS = 2000;
      let result: ChatAudit | null = null;
      let lastCapacityError: any = null;

      for (let attempt = 0; attempt < MAX_EXPONENTIAL_ATTEMPTS; attempt++) {
        try {
          if (attempt > 0) {
            setAuditStage(
              `Reintentando auditoría con IA (intento ${attempt + 1}/${MAX_EXPONENTIAL_ATTEMPTS})...`
            );
          }
          result = await executeSingleAuditAttempt();
          break;
        } catch (err: any) {
          lastCapacityError = err;
          const statusCode = Number(err?.statusCode) || 0;
          const canRetry =
            attempt < MAX_EXPONENTIAL_ATTEMPTS - 1 &&
            (Boolean(err?.retryable) || statusCode === 502 || statusCode === 503 || statusCode === 504);

          if (!canRetry) {
            throw err;
          }

          // Exponential backoff: 2s -> 4s -> 8s (+ jitter up to 600ms)
          const exponentialDelay =
            BASE_BACKOFF_MS * Math.pow(2, attempt) + Math.floor(Math.random() * 600);
          const statusLabel =
            statusCode === 504
              ? `Tiempo de espera agotado (504, intento ${attempt + 1}/${MAX_EXPONENTIAL_ATTEMPTS}).`
              : `Servidor de IA ocupado (503, intento ${attempt + 1}/${MAX_EXPONENTIAL_ATTEMPTS}).`;

          await sleepWithBackoffStatus(exponentialDelay, statusLabel);
          await apiFetch('/api/health').catch(() => null);
        }
      }

      if (!result) {
        throw (
          lastCapacityError ||
          new Error(
            'El modelo de IA continúa con alta demanda tras varios reintentos. Intentá nuevamente en unos segundos.'
          )
        );
      }

      result.sourceType = isPdfUploaded
        ? 'PDF'
        : isImageUploaded
          ? 'IMAGE'
          : uploadedFile
            ? 'FILE'
            : 'TEXT';
      recordLocalAiUsage(result.aiUsage);
      setBudgetVersion((v) => v + 1);
      if (user && result.aiUsage) {
        void authFetch('/api/db/spend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ usage: result.aiUsage })
        }).catch(() => null);
      }
      void apiFetch('/api/budget/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setServerBudgetStatus(data);
        })
        .catch(() => null);
      const detectedOp = detectOperatorFromTranscript(result.transcribedText || '');
      if (detectedOp) {
        result.operadorAuditado = detectedOp;
      }
      baseAuditRef.current = JSON.parse(JSON.stringify(result));
      aiOriginalAuditRef.current = JSON.parse(JSON.stringify(result));
      setAuditResult(result);

      setMetadata({
        operadorAuditado: detectedOp || result.operadorAuditado || metadata.operadorAuditado,
        fechaConversacion: result.fechaConversacion || metadata.fechaConversacion,
        horaConversacion: result.horaConversacion || metadata.horaConversacion,
        linkConversacion: result.linkConversacion || metadata.linkConversacion,
        canalAuditado: result.canalAuditado || metadata.canalAuditado,
        motivoAuditoria: result.motivoAuditoria || metadata.motivoAuditoria,
        empresaAuditora: result.empresaAuditora || metadata.empresaAuditora,
        auditor: result.auditor || metadata.auditor,
        dniCliente: result.dniCliente || metadata.dniCliente,
        tuvoCritico: result.tuvoCritico || metadata.tuvoCritico || 'No',
        figuraEnSistemas: result.figuraEnSistemas || metadata.figuraEnSistemas || 'Sí',
        riesgoChurn: result.riesgoChurn || metadata.riesgoChurn || 'Bajo',
        clientePerdido:
          typeof result.clientePerdido === 'boolean'
            ? result.clientePerdido
            : Boolean(metadata.clientePerdido)
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError' || Number(err?.statusCode) === 504;
      setError(
        err?.message ||
          (isTimeout
            ? 'La solicitud excedió el tiempo de espera tras varios reintentos automáticos (504). Intentá nuevamente o completá el Formulario Manual.'
            : 'Ocurrió un error al procesar la auditoría del chat.')
      );
    } finally {
      setIsAuditing(false);
      setAuditStage('');
    }
  };

  const openManualForm = () => {
    const blank: ChatAudit = {
      ...createBlankAudit(metadata),
      transcribedText: chatText.trim() || undefined,
      sourceType
    };
    baseAuditRef.current = JSON.parse(JSON.stringify(blank));
    aiOriginalAuditRef.current = null;
    setAuditResult(blank);
  };

  const resetAudit = () => {
    if (pdfDownload?.blobUrl) {
      URL.revokeObjectURL(pdfDownload.blobUrl);
    }
    setPdfDownload(null);
    setPdfJustDownloaded(false);
    setShowPdfPreview(false);
    setPdfError(null);
    baseAuditRef.current = null;
    aiOriginalAuditRef.current = null;
    setAuditResult(null);
    setLearningNotice(null);
    setLearningDialogOpen(false);
    setChatText('');
    clearUploadedFile();
    userChangedChannelRef.current = false;
    setError(null);
    setChatFilter('');
    setSpeakerFilter('TODOS');
  };

  const handleDownloadPdf = () => {
    if (!auditResult) return;
    setPdfError(null);
    try {
      if (pdfDownload?.blobUrl) {
        URL.revokeObjectURL(pdfDownload.blobUrl);
      }
      const generated = exportChatAuditPDF(auditResult, { keepUrlAlive: true });
      setPdfDownload({ filename: generated.filename, blobUrl: generated.blobUrl });
      setPdfJustDownloaded(true);
      setTimeout(() => setPdfJustDownloaded(false), 3000);
    } catch (err: any) {
      console.error('Error al generar PDF:', err);
      setPdfError(err?.message || 'No se pudo generar el PDF de la auditoría.');
    }
  };

  const loadPresetChat = (preset: 1 | 2 | 3) => {
    clearUploadedFile();
    userChangedChannelRef.current = false;
    const today = new Date().toISOString().split('T')[0];

    if (preset === 1) {
      setMetadata({
        operadorAuditado: 'Bot - Centofanti Matias',
        fechaConversacion: today,
        horaConversacion: '10:02',
        linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-904812',
        canalAuditado: 'WhatsApp IN',
        motivoAuditoria: 'Muestra calidad',
        empresaAuditora: 'Agea',
        auditor: 'Calidad Agea',
        dniCliente: '00567890'
      });
      setChatText(`[10:02] Cliente: Hola, quiero dar de baja mi tarjeta 365 Clásica y Clarín.com porque me aumentó mucho la cuota.
[10:03] Operador: ¡Hola Laura! Soy Matías Centofanti de 365, ¡muchas gracias por contactarte con nosotros! Por favor aguardame un momento en línea que voy a chequear tu suscripción. ¿Me confirmás tu DNI para validar titularidad?
[10:04] Cliente: Mi DNI es 34.567.890.
[10:05] Operador: Muchas gracias por la espera, Laura. Visualizo que contás con Combo Clarín.com + 365 Clásica. Para que no pierdas tus beneficios en comercios ni la cobertura de Universal Assistance, puedo ofrecerte mantener Clarín.com a un valor promocional de $1.220 por mes durante 9 meses, con bonificación del 100% en el Abono Suscriptor por 9 meses. Te aclaro que finalizado el plazo de promoción abonarás el precio de lista vigente. ¿Te parece conveniente aprovecharlo?
[10:06] Cliente: Sí, por $1.220 finales con el abono bonificado me sirve muchísimo. Dale, aplicalo.
[10:07] Operador: ¡Excelente! Resumen de tu gestión: aplicamos la promoción de $1.220 por 9 meses en Clarín.com + 100% de bonificación en Abono Suscriptor por 9 meses (finalizado el plazo abonarás precio de lista vigente), visible desde tu próximo cierre de facturación. Tu número de gestión registrada es CTR-48210. ¿Tenés alguna otra consulta?
[10:08] Cliente: No, todo clarísimo. ¡Muchas gracias!
[10:09] Operador: Gracias a vos por comunicarte con 365, Laura. ¡Que tengas un excelente día! Te invito a responder la breve encuesta de satisfacción al finalizar.`);
    } else if (preset === 2) {
      setMetadata({
        operadorAuditado: 'Bot - Romano Julian',
        fechaConversacion: today,
        horaConversacion: '14:10',
        linkConversacion: 'https://bo-chats.agea.com.ar/session/WM-771204',
        canalAuditado: 'WhatsApp WAme',
        motivoAuditoria: 'Frecuencia',
        empresaAuditora: 'Activo',
        auditor: 'Dono Carolina (Calidad)',
        dniCliente: '00881234'
      });
      setChatText(`[14:10] Cliente: Buenas tardes, necesito cancelar mi Combo Clarin.com + 365 porque esta caro.
[14:15] Operador: hola q tal decime tu dni para ver tu cuenta
[14:16] Cliente: 00881234
[14:22] Operador: aca veo q tenes clarin y 365 clasica. si queres te tramito la baja ahora rapido y listo
[14:23] Cliente: Bueno dale dalo de baja.
[14:24] Operador: listo ya te cargue la baja saludos`);
    } else {
      setMetadata({
        operadorAuditado: 'Bot - Alvarez Velasco Francesca Pamela',
        fechaConversacion: today,
        horaConversacion: '16:30',
        linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-553901',
        canalAuditado: 'WhatsApp OUT',
        motivoAuditoria: 'Remonitoreo Calidad',
        empresaAuditora: 'Agea',
        auditor: 'Cifre Belén (Líder)',
        dniCliente: '00112099'
      });
      setChatText(`[16:30] Operador: ¡Hola Martín! Soy Francesca de 365. Nos comunicamos por tu solicitud de baja del botón web. ¿Podemos revisar una alternativa para que conserves tu Combo Clarín.com + 365 Clásica?
[16:31] Cliente: Sí, soy Martín, DNI 00112099. Quiero dar de baja porque se fue muy caro.
[16:32] Operador: Entiendo perfectamente, Martín. Te ofrezco una promoción especial de $990 fijos por 12 meses con todo incluido y sin aumentos nunca más.
[16:34] Cliente: Ah buenisimo, si es $990 por 12 meses sin aumentos acepto.
[16:35] Operador: Genial, ya quedó cargado en el sistema. ¡Muchas gracias por tu tiempo y buen día!`);
    }
  };

  // Pantalla de acceso: sin sesión no se muestra la app (las rutas /api la exigen).
  // Con contraseña temporal, primero hay que elegir una propia.
  if (!sessionUser) {
    return <LoginScreen />;
  }
  if (!user) {
    return <ForcedPasswordChangeScreen />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="sticky top-0 z-50 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="h-14 flex items-center justify-between gap-3">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('RANKING');
            }}
            className="flex items-center gap-2 text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <img src="/logo-365.png" alt="AuditIA - Inicio" width={32} height={32} className="w-8 h-8 object-contain" />
          </a>


          <div className="flex items-center gap-2.5 shrink-0">
            {can('motor') && (
              <button
                type="button"
                onClick={() => setActiveTab('AUTONOMOUS')}
                title="Configurar motor Gemini vs. Copilot API, presupuesto diario y Backup BKCP"
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  budgetStatus.isExceeded100Pct
                    ? 'border-rose-300 bg-rose-50 text-rose-800'
                    : budgetStatus.isWarning80Pct
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    budgetStatus.isExceeded100Pct
                      ? 'bg-rose-600'
                      : budgetStatus.isWarning80Pct
                        ? 'bg-amber-500 animate-pulse'
                        : llmProvider === 'copilot'
                          ? 'bg-indigo-600'
                          : 'bg-brand-blue'
                  }`}
                />
                <span>
                  {budgetStatus.isWarning80Pct
                    ? `IA ${budgetStatus.usagePct}% · ${llmProvider === 'copilot' ? 'Copilot' : 'Gemini'}`
                    : `Motor: ${llmProvider === 'copilot' ? 'Copilot' : 'Gemini'}`}
                </span>
              </button>
            )}

            {can('auditar') && (auditResult ? (
              <button
                type="button"
                onClick={resetAudit}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Nueva Auditoría
              </button>
            ) : (
              <button
                type="button"
                onClick={openManualForm}
                className="px-4 py-2 text-xs font-semibold text-white bg-brand-blue hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Formulario Manual
              </button>
            ))}

            {user ? (
              <div className="flex items-center gap-1.5 pl-1.5 border-l border-slate-200 shrink-0">
                <span
                  title={`${user.email || 'Cuenta conectada'}${role ? ` · ${ROLE_LABELS[role]}` : ''}`}
                  className="hidden md:inline max-w-[130px] truncate text-[11px] font-medium text-slate-600"
                >
                  {user.displayName || user.email}
                </span>
                {role && (
                  <span className="hidden lg:inline px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-600 whitespace-nowrap">
                    {ROLE_LABELS[role]}
                  </span>
                )}
                <ThemeToggle />
                <button
                  type="button"
                  onClick={() => setShowPasswordDialog(true)}
                  title="Cambiar contraseña"
                  aria-label="Cambiar contraseña"
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : null}
          </div>
          </div>
          <nav aria-label="Secciones" className="no-scrollbar -mb-px flex items-center gap-1 overflow-x-auto text-[13px] font-medium">
            {can('auditar') && (
              <button
                type="button"
                onClick={() => setActiveTab('AUDIT')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'AUDIT'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Auditar Chat
              </button>
            )}
            {can('ver') && (
              <button
                type="button"
                onClick={() => setActiveTab('RANKING')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'RANKING'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Ranking
              </button>
            )}
            {can('ver') && (
              <button
                type="button"
                onClick={() => setActiveTab('CRITICAL_ERRORS')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'CRITICAL_ERRORS'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Errores Críticos
              </button>
            )}
            {can('ver') && (
              <button
                type="button"
                onClick={() => setActiveTab('TRENDS')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'TRENDS'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Tendencias
              </button>
            )}
            {can('entrenar') && (
              <button
                type="button"
                onClick={() => setActiveTab('SELF_TRAINING')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'SELF_TRAINING'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <span>Autoalimentación IA</span>
                {trainingExamples.filter((e) => e.active).length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-mono font-bold text-brand-blue">
                    {trainingExamples.filter((e) => e.active).length}
                  </span>
                )}
              </button>
            )}
            {can('motor') && (
              <button
                type="button"
                onClick={() => setActiveTab('AUTONOMOUS')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'AUTONOMOUS'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Autonomía IA
              </button>
            )}
            {can('usuarios') && (
              <button
                type="button"
                onClick={() => setActiveTab('USERS')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'USERS'
                    ? 'border-brand-blue text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Usuarios
              </button>
            )}
          </nav>
        </div>
      </header>

      {showPasswordDialog && <ChangePasswordDialog onClose={() => setShowPasswordDialog(false)} />}
      <main className="max-w-6xl mx-auto px-6 py-10 space-y-6">
        {authError && (
          <div
            role="alert"
            className="max-w-5xl mx-auto p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs font-medium text-rose-900 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{authError}</span>
          </div>
        )}
        {pendingDbAudits > 0 && (
          <div
            role="status"
            className="max-w-5xl mx-auto p-3 rounded-xl border border-amber-300 bg-amber-50 text-xs font-medium text-amber-950 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {pendingDbAudits === 1
                ? '1 auditoría todavía no se guardó en la base de datos.'
                : `${pendingDbAudits} auditorías todavía no se guardaron en la base de datos.`}{' '}
              Se reintenta sola cada minuto; no cierres esta pestaña hasta que desaparezca este aviso.
            </span>
          </div>
        )}
        {budgetStatus.isWarning80Pct &&
          activeTab !== 'AUTONOMOUS' &&
          dismissedBudgetBannerKey !== `${budgetStatus.date}:${budgetStatus.isExceeded100Pct ? '100' : '80'}` && (
            <div
              role="alert"
              className={`max-w-5xl mx-auto p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                budgetStatus.isExceeded100Pct
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <BellRing
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    budgetStatus.isExceeded100Pct ? 'text-rose-600' : 'text-amber-600 animate-pulse'
                  }`}
                />
                <div className="space-y-0.5">
                  <div className="font-bold">
                    {budgetStatus.isExceeded100Pct
                      ? 'Alerta Crítica: consumo diario de IA alcanzó o superó el 100% del presupuesto máximo'
                      : 'Alerta al Auditor: el consumo estimado de IA superó el 80% del Presupuesto Diario Máximo'}
                  </div>
                  <p className="text-[11px] opacity-90">
                    Consumo estimado hoy:{' '}
                    <strong className="font-mono">${budgetStatus.estimatedDailySpendUsd.toFixed(4)} USD</strong>{' '}
                    de{' '}
                    <strong className="font-mono">${budgetStatus.maxDailyBudgetUsd.toFixed(2)} USD</strong>{' '}
                    ({budgetStatus.usagePct}%).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {can('motor') && (<button
                  type="button"
                  onClick={() => setActiveTab('AUTONOMOUS')}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  Ajustar Presupuesto
                </button>)}
                <button
                  type="button"
                  onClick={() =>
                    setDismissedBudgetBannerKey(
                      `${budgetStatus.date}:${budgetStatus.isExceeded100Pct ? '100' : '80'}`
                    )
                  }
                  aria-label="Cerrar alerta de presupuesto"
                  className="p-1 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        {activeTab === 'USERS' && can('usuarios') ? (
          <UserManagementPanel />
        ) : activeTab === 'RANKING' ? (
          <OperatorRanking
            refreshTrigger={storageVersion}
            onOpenAudit={(audit) => void openStoredAudit(audit)}
            loadFullAudit={loadFullStoredAudit}
          />
        ) : activeTab === 'CRITICAL_ERRORS' ? (
          <CriticalErrorsSummary
            refreshTrigger={storageVersion}
            onOpenAudit={(audit) => void openStoredAudit(audit)}
            loadFullAudit={loadFullStoredAudit}
          />
        ) : activeTab === 'TRENDS' ? (
          <div className="space-y-8">
            <TrendsDateRangeBar
              fromMonth={trendsRange.from}
              toMonth={trendsRange.to}
              availableMonths={availableTrendsMonths}
              onChange={(from, to) => setTrendsRange({ from, to })}
            />
            <ComboOutcomeDashboard refreshTrigger={storageVersion} fromMonth={trendsRange.from} toMonth={trendsRange.to} />
            <ExecutiveMonthlyReport
              currentAudit={auditResult}
              refreshTrigger={storageVersion}
              fromMonth={trendsRange.from}
              toMonth={trendsRange.to}
              onRangeChange={(from, to) => setTrendsRange({ from, to })}
            />
            <div className="min-h-[250px] overflow-hidden">
              <PerformanceTrendChart
                currentAudit={auditResult}
                fromMonth={trendsRange.from}
                toMonth={trendsRange.to}
                onClearDateRange={() => setTrendsRange({ from: '', to: '' })}
              />
            </div>
          </div>
        ) : activeTab === 'SELF_TRAINING' ? (
          <SelfTrainingPanel
            examples={trainingExamples}
            onChange={handleTrainingExamplesChange}
            draftPreload={trainingDraftPreload}
            onClearDraftPreload={() => setTrainingDraftPreload(null)}
            canTrain={can('entrenar')}
            auditContext={{
              customGlossaryText: glossaryText,
              customPromosText: promosText,
              keywordRules: keywordRigidity,
              preferredProvider: llmProvider,
              fallbackToGemini
            }}
            onBudgetRefresh={() => {
              setBudgetVersion((v) => v + 1);
              void apiFetch('/api/budget/status')
                .then((r) => (r.ok ? r.json() : null))
                .then((data) => {
                  if (data) setServerBudgetStatus(data);
                })
                .catch(() => null);
            }}
          />
        ) : activeTab === 'AUTONOMOUS' ? (
          <AutonomousEnginePanel
            glossaryText={glossaryText}
            onGlossaryChange={setGlossaryText}
            promosText={promosText}
            onPromosChange={setPromosText}
            keywordRigidity={keywordRigidity}
            onKeywordConfigChange={handleKeywordConfigChange}
            llmProvider={llmProvider}
            onProviderChange={handleProviderChange}
            fallbackToGemini={fallbackToGemini}
            onFallbackChange={handleFallbackChange}
            injectLearnedBackup={injectLearnedBackup}
            onInjectBackupChange={handleInjectBackupChange}
            maxDailyBudgetUsd={maxDailyBudgetUsd}
            onMaxDailyBudgetChange={handleMaxDailyBudgetChange}
            budgetStatus={budgetStatus}
            onServerBudgetStatus={setServerBudgetStatus}
            storageVersion={storageVersion}
            trainingExamples={trainingExamples}
            authFetch={authFetch}
            isAuthenticated={Boolean(user)}
            dbAutonomousRuns={dbAutonomousRuns}
            dbAutonomousConfig={dbAutonomousConfig}
            dbLatestBackup={dbLatestBackup}
            onTrainingExamplesRestored={(restored) => {
              setTrainingExamples(restored);
              setStorageVersion((v) => v + 1);
            }}
            onAuditsCompleted={(audits) => {
              let latestList: StoredAuditSummary[] = [];
              for (const item of audits) {
                latestList = saveAuditToStorage(item);
                recordLocalAiUsage(item.aiUsage);
                if (user && item.aiUsage) {
                  void authFetch('/api/db/spend', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ usage: item.aiUsage })
                  }).catch(() => null);
                }
              }
              if (user && latestList.length > 0 && audits.length > 0) {
                const completedIds = new Set(audits.map((a) => resolveEntryIdAgainst(latestList, a)));
                const toSync = latestList.filter((entry) => completedIds.has(entry.id));
                if (toSync.length > 0) {
                  void syncAuditsToDb(authFetch, toSync);
                }
              }
              setBudgetVersion((v) => v + 1);
              setStorageVersion((v) => v + 1);
            }}
            onOpenAudit={(audit) => {
              baseAuditRef.current = JSON.parse(JSON.stringify(audit));
              // Viene del motor autónomo: es la salida de la IA sin correcciones.
              aiOriginalAuditRef.current = JSON.parse(JSON.stringify(audit));
              setAuditResult(audit);
              setActiveTab('AUDIT');
            }}
          />
        ) : (
          <AnimatePresence mode="wait">
            {!auditResult ? (
              <motion.div
                key="chat-audit-intake"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.16 }}
                className="max-w-5xl mx-auto space-y-8"
              >
                {/* Form Metadata Pre-fill Card (Replicating the 9 header fields) */}
                <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
                  <div
                    className={`flex items-center justify-between gap-3 ${showMetaForm ? 'pb-3 border-b border-slate-200' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setShowMetaForm((v) => !v)}
                      className="min-w-0 text-left cursor-pointer"
                      aria-expanded={showMetaForm}
                    >
                      <h2 className="text-sm font-semibold text-slate-900">Datos de la Gestión BO</h2>
                      <p className="text-xs text-slate-500 truncate">
                        {showMetaForm
                          ? 'La IA completará o ajustará estos campos si detecta datos en el chat'
                          : `${metadata.operadorAuditado || 'Sin operador'} · ${metadata.canalAuditado || 'Sin canal'} · ${metadata.fechaConversacion || 'Sin fecha'}`}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMetaForm((v) => !v)}
                      className="p-2 text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer shrink-0"
                      aria-label={showMetaForm ? 'Contraer datos de la gestión' : 'Expandir datos de la gestión'}
                    >
                      {showMetaForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {showMetaForm && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="lg:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Operador auditado
                      </label>
                      <select
                        value={metadata.operadorAuditado}
                        onChange={(e) => setMetadata({ ...metadata, operadorAuditado: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {OPERADORES_AUDITADOS.map((op) => (
                          <option key={op} value={op}>{op}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Dni cliente
                      </label>
                      <input
                        type="text"
                        placeholder="Ej: 00567890"
                        value={metadata.dniCliente}
                        onChange={(e) => setMetadata({ ...metadata, dniCliente: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fecha de la conversación
                      </label>
                      <input
                        type="date"
                        value={metadata.fechaConversacion}
                        onChange={(e) => setMetadata({ ...metadata, fechaConversacion: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Hora de la conversación
                      </label>
                      <input
                        type="time"
                        value={metadata.horaConversacion}
                        onChange={(e) => setMetadata({ ...metadata, horaConversacion: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Canal Auditado
                      </label>
                      <select
                        value={metadata.canalAuditado}
                        onChange={(e) => {
                          userChangedChannelRef.current = true;
                          setMetadata({ ...metadata, canalAuditado: e.target.value });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {CANALES_AUDITADOS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Motivo de Auditoría
                      </label>
                      <select
                        value={metadata.motivoAuditoria}
                        onChange={(e) => setMetadata({ ...metadata, motivoAuditoria: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {MOTIVOS_AUDITORIA.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Empresa Auditora
                      </label>
                      <select
                        value={metadata.empresaAuditora}
                        onChange={(e) => setMetadata({ ...metadata, empresaAuditora: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {EMPRESAS_AUDITORAS.map((emp) => (
                          <option key={emp} value={emp}>{emp}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Auditor
                      </label>
                      <select
                        value={metadata.auditor}
                        onChange={(e) => setMetadata({ ...metadata, auditor: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {AUDITORES.map((aud) => (
                          <option key={aud} value={aud}>{aud}</option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Link conversación
                      </label>
                      <input
                        type="text"
                        placeholder="https://crm.agea.com.ar/chats/..."
                        value={metadata.linkConversacion}
                        onChange={(e) => setMetadata({ ...metadata, linkConversacion: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        ¿Tuvo Error Crítico?
                      </label>
                      <select
                        value={metadata.tuvoCritico || 'No'}
                        onChange={(e) =>
                          setMetadata({
                            ...metadata,
                            tuvoCritico: e.target.value as 'Sí' | 'No',
                            figuraEnSistemas: metadata.figuraEnSistemas || 'Sí'
                          })
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {YES_NO_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Figura en Sistemas (aunque no tenga)
                      </label>
                      <select
                        value={metadata.figuraEnSistemas || 'Sí'}
                        onChange={(e) =>
                          setMetadata({
                            ...metadata,
                            figuraEnSistemas: e.target.value as 'Sí' | 'No'
                          })
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {YES_NO_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt === 'Sí' ? 'Sí — Registrado en Sistemas' : 'No'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Riesgo de Churn / Baja
                      </label>
                      <select
                        value={metadata.riesgoChurn || 'Bajo'}
                        onChange={(e) => {
                          const nextRisk = e.target.value as NonNullable<ChatAuditMetadata['riesgoChurn']>;
                          setMetadata({
                            ...metadata,
                            riesgoChurn: nextRisk,
                            clientePerdido:
                              nextRisk === 'Baja Confirmada' ? true : metadata.clientePerdido
                          });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        {CHURN_RISK_OPTIONS.map((risk) => (
                          <option key={risk} value={risk}>
                            {risk}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Estado del Cliente (Mes)
                      </label>
                      <select
                        value={metadata.clientePerdido ? 'PERDIDO' : 'RETENIDO'}
                        onChange={(e) =>
                          setMetadata({
                            ...metadata,
                            clientePerdido: e.target.value === 'PERDIDO'
                          })
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                      >
                        <option value="RETENIDO">Retenido / Activo</option>
                        <option value="PERDIDO">Cliente Perdido (Baja)</option>
                      </select>
                    </div>
                  </div>
                  )}
                </div>

                {/* Glossary, Retention Promos & Keyword Rigidity Manager */}
                <GlossaryManager
                  glossaryText={glossaryText}
                  onGlossaryChange={setGlossaryText}
                  promosText={promosText}
                  onPromosChange={setPromosText}
                  keywordConfig={keywordRigidity}
                  onKeywordConfigChange={handleKeywordConfigChange}
                  sampleChatText={chatText}
                />

                {/* External Systems Integration Panel (Botmaker + 2 CRMs) */}
                <SystemIntegrationsPanel
                  dniCliente={metadata.dniCliente}
                  linkConversacion={metadata.linkConversacion}
                  externalContext={externalContext}
                  onExternalContextChange={setExternalContext}
                  autoFetchEnabled={autoFetchIntegrations}
                  onAutoFetchChange={setAutoFetchIntegrations}
                />

                {/* Chat Input & PDF / Screenshot Upload */}
                <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
                  <div className="flex flex-col lg:flex-row gap-6">
                    {/* Text Chat Input */}
                    <div className="flex-1 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          Historial de Chat (Texto con marcas horarias)
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] text-slate-500">Ejemplos:</span>
                          <button
                            type="button"
                            onClick={() => loadPresetChat(1)}
                            className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md border border-emerald-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            WA IN ($1220 x 9 OK)
                          </button>
                          <button
                            type="button"
                            onClick={() => loadPresetChat(2)}
                            className="px-2.5 py-1 text-xs font-medium text-rose-800 bg-rose-50 hover:bg-rose-100 rounded-md border border-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            WA ME (PEC + SLA)
                          </button>
                          <button
                            type="button"
                            onClick={() => loadPresetChat(3)}
                            className="px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-md border border-amber-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            WA OUT (Promo Fuera de Base)
                          </button>
                        </div>
                      </div>

                      <div className="relative">
                        <textarea
                          id="chat-transcript"
                          className="w-full h-64 p-4 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-colors resize-none font-mono leading-relaxed outline-none"
                          placeholder="[10:02] Cliente: Hola, quiero dar de baja...&#10;[10:03] Operador: ¡Buenos días! Mi nombre es..."
                          value={chatText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChatText(val);
                            if (!userChangedChannelRef.current) {
                              const detected = detectChannelFromTranscript(val);
                              if (
                                detected === 'Mail' &&
                                metadata.canalAuditado !== 'Mail'
                              ) {
                                setMetadata((prev) => ({ ...prev, canalAuditado: 'Mail' }));
                              }
                            }
                          }}
                          disabled={!!uploadedImagePreview || isPdfUploaded}
                        />
                        {(uploadedImagePreview || isPdfUploaded) && (
                          <div className="absolute inset-0 bg-white/85 rounded-xl flex items-center justify-center p-4 text-center">
                            <p className="text-xs font-medium text-slate-700 max-w-sm">
                              {isPdfUploaded
                                ? 'Se extraerá automáticamente toda la conversación y marcas horarias del PDF adjunto al iniciar la auditoría.'
                                : 'Se extraerá el diálogo automáticamente desde la captura de pantalla adjunta.'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* PDF, Screenshot or Log File Upload */}
                    <div className="w-full lg:w-72 space-y-3 shrink-0">
                      <span className="text-xs font-semibold text-slate-700 block">
                        PDF de Conversación, Captura, EML o Log
                      </span>

                      <div className="relative border border-dashed border-slate-300 hover:border-brand-blue rounded-xl h-64 flex flex-col items-center justify-center p-4 text-center bg-slate-50/50 transition-colors overflow-hidden">
                        {!uploadedFile && (
                          <input
                            type="file"
                            accept="image/*,.pdf,application/pdf,.eml,message/rfc822,.txt,.csv,.json"
                            onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                            className="absolute inset-0 opacity-0 cursor-pointer"
                          />
                        )}

                        {uploadedImagePreview ? (
                          <div className="relative w-full h-full flex flex-col items-center justify-center gap-2">
                            <img
                              src={uploadedImagePreview}
                              alt="Vista previa de captura de chat"
                              referrerPolicy="no-referrer"
                              className="max-h-44 rounded-lg border border-slate-200 object-contain"
                            />
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-medium text-slate-700 truncate max-w-[160px]">
                                {uploadedFile?.name}
                              </span>
                              <button
                                type="button"
                                onClick={clearUploadedFile}
                                className="text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-0.5 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" /> Quitar
                              </button>
                            </div>
                          </div>
                        ) : isPdfUploaded && uploadedFile ? (
                          <div className="space-y-2.5 px-2">
                            <div className="w-11 h-11 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-700">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-slate-900 truncate max-w-[210px]">
                                {uploadedFile.name}
                              </p>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                                PDF · {(uploadedFile.size / 1024).toFixed(1)} KB
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={clearUploadedFile}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" /> Quitar PDF
                            </button>
                          </div>
                        ) : uploadedFile ? (
                          <div className="space-y-2">
                            <Upload className="w-6 h-6 text-brand-blue mx-auto" />
                            <p className="text-xs font-semibold text-slate-800 truncate max-w-[210px]">
                              {uploadedFile.name}
                            </p>
                            <button
                              type="button"
                              onClick={clearUploadedFile}
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              Quitar archivo
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2 pointer-events-none">
                            <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
                              <FileImage className="w-5 h-5" />
                            </div>
                            <p className="text-xs font-medium text-slate-700">
                              Sube PDF, captura, EML o log
                            </p>
                            <p className="text-[11px] text-slate-400">
                              PDF, PNG, JPG, WEBP, EML, TXT o CSV
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {error && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-800 bg-rose-50 border border-rose-200 p-3.5 rounded-lg text-xs font-medium">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleAudit}
                          disabled={isAuditing || !canAudit}
                          className="px-3 py-1.5 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Reintentar
                        </button>
                        <button
                          type="button"
                          onClick={openManualForm}
                          className="px-3 py-1.5 rounded-md bg-white border border-rose-300 hover:bg-rose-100/60 text-rose-800 font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Formulario Manual
                        </button>
                      </div>
                    </div>
                  )}

                  {liveSensitiveAlerts.length > 0 && dismissedSensitiveSig !== liveSensitiveSig && (
                    <div
                      role="alert"
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/80 border border-blue-300 text-slate-900 p-3.5 rounded-lg text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <BellRing className="w-4 h-4 text-brand-blue shrink-0 mt-0.5 animate-pulse" />
                        <div className="space-y-1 min-w-0">
                          <div className="font-bold text-slate-900">
                            Notificación en tiempo real · Tema sensible detectado en el chat
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {liveSensitiveAlerts.map((kw) => (
                              <span
                                key={`live-${kw}`}
                                className="px-2 py-0.5 rounded-md bg-white border border-blue-300 text-[11px] font-semibold text-brand-blue"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDismissedSensitiveSig(liveSensitiveSig)}
                        aria-label="Cerrar notificación temporal"
                        className="self-start sm:self-center p-1 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      id="trigger-audit-btn"
                      onClick={handleAudit}
                      disabled={isAuditing || !canAudit}
                      className={`flex-1 py-3 px-6 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                        isAuditing || !canAudit
                          ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          : 'bg-brand-blue hover:bg-blue-700 text-white cursor-pointer'
                      }`}
                    >
                      {isAuditing ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>
                            {auditStage ||
                              (isPdfUploaded
                                ? 'Extrayendo PDF y auditando chat BO...'
                                : uploadedImagePreview
                                  ? 'Extrayendo chat y auditando...'
                                  : 'Auditando chat BO...')}
                          </span>
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          <span>
                            Auditar Chat con {llmProvider === 'copilot' ? 'Copilot API' : 'Gemini IA'}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={openManualForm}
                      className="px-5 py-3 rounded-lg text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ClipboardEdit className="w-4 h-4" />
                      <span>Completar Manualmente</span>
                    </button>
                  </div>
                </div>

                {/* Historical Trends on Home */}
                <div className="pt-4 min-h-[250px] overflow-hidden">
                  <PerformanceTrendChart currentAudit={null} />
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="chat-audit-result"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="space-y-8"
              >
                {/* Action Bar */}
                {learningDialogOpen && aiOriginalAuditRef.current && (
                  <LearningSubmitDialog
                    aiAudit={aiOriginalAuditRef.current}
                    humanAudit={auditResult}
                    onClose={() => setLearningDialogOpen(false)}
                    onSubmitted={(msg) => {
                      setLearningDialogOpen(false);
                      setLearningNotice(msg);
                    }}
                  />
                )}
                {learningNotice && (
                  <div className="max-w-5xl mx-auto rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex justify-between gap-3">
                    <span>{learningNotice}</span>
                    <button type="button" onClick={() => setLearningNotice(null)} className="font-semibold cursor-pointer">
                      Cerrar
                    </button>
                  </div>
                )}
                {auditResult.revisionHumana?.requerida && (
                  <div
                    role="status"
                    className="max-w-5xl mx-auto rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1"
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      Conviene que una persona revise {auditResult.revisionHumana.motivos.length === 1 ? 'este punto' : `estos ${auditResult.revisionHumana.motivos.length} puntos`} antes de cerrar la auditoría
                    </p>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {auditResult.revisionHumana.motivos.slice(0, 8).map((m, i) => (
                        <li key={`${m.criterio}-${i}`}>
                          <span className="font-semibold">{m.label}:</span> {m.motivo}
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-amber-900/80">
                      El puntaje no se modificó: si corregís algún criterio, enviá la corrección con "Entrenar IA con este chat"
                      para que la IA aprenda.
                    </p>
                  </div>
                )}
                {(auditResult.trainingExamplesUsed?.length || auditResult.learningUsed?.length || aiOriginalAuditRef.current) && (
                  <div className="max-w-5xl mx-auto rounded-lg border border-blue-100 bg-blue-50/50 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
                    {auditResult.trainingExamplesUsed && auditResult.trainingExamplesUsed.length > 0 && (
                      <p>
                        <span className="font-semibold text-slate-800">Casos de autoalimentación usados como referencia:</span>{' '}
                        {auditResult.trainingExamplesUsed.map((u) => u.title).join(' · ')}
                      </p>
                    )}
                    {auditResult.learningUsed && auditResult.learningUsed.length > 0 && (
                      <p>
                        <span className="font-semibold text-slate-800">Aprendizajes aprobados usados como antecedente:</span>{' '}
                        {auditResult.learningUsed.length} (
                        {Array.from(new Set(auditResult.learningUsed.map((u) => criterionLabel(u.criterio)))).join(', ')})
                      </p>
                    )}
                    {aiOriginalAuditRef.current && (
                      <p className="mt-0.5">
                        Si la IA se equivocó en algún criterio, corregilo en el formulario y tocá{' '}
                        <span className="font-semibold">Entrenar IA con este chat</span>: la IA aprende de cada corrección y
                        se mide cuánto coincide con vos.
                      </p>
                    )}
                  </div>
                )}
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={resetAudit}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
                  >
                    &larr; Volver e iniciar nueva auditoría
                  </button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleSendAuditToTraining}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-blue-50/70 text-brand-blue rounded-lg text-xs font-semibold border border-blue-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BookOpenCheck className="w-3.5 h-3.5" />
                      <span>
                        Entrenar IA con este chat
                        {pendingCorrectionsCount > 0 ? ` (${pendingCorrectionsCount} corrección${pendingCorrectionsCount === 1 ? '' : 'es'})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        pdfJustDownloaded
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-brand-blue hover:bg-blue-700'
                      }`}
                    >
                      {pdfJustDownloaded ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <FileDown className="w-3.5 h-3.5" />
                      )}
                      <span>{pdfJustDownloaded ? 'PDF Descargado' : 'Descargar PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Imprimir
                    </button>
                  </div>
                </div>

                {pdfError && (
                  <div className="max-w-5xl mx-auto p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{pdfError}</span>
                  </div>
                )}

                {pdfDownload && (
                  <div className="max-w-5xl mx-auto px-4 py-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 text-emerald-900 min-w-0">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        PDF listo: <strong className="font-mono">{pdfDownload.filename}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={pdfDownload.blobUrl}
                        download={pdfDownload.filename}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg font-semibold transition-colors whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>Guardar archivo</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setShowPdfPreview(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Vista previa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          URL.revokeObjectURL(pdfDownload.blobUrl);
                          setPdfDownload(null);
                          setShowPdfPreview(false);
                        }}
                        aria-label="Cerrar aviso de PDF"
                        className="p-1 text-emerald-700 hover:text-emerald-950 rounded-md cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {showPdfPreview && pdfDownload && (
                  <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
                    <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl h-[85vh] flex flex-col overflow-hidden">
                      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
                        <div className="text-xs font-semibold text-slate-900 truncate font-mono">
                          {pdfDownload.filename}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={pdfDownload.blobUrl}
                            download={pdfDownload.filename}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>Descargar PDF</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => setShowPdfPreview(false)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg cursor-pointer"
                            aria-label="Cerrar vista previa"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <iframe
                        src={pdfDownload.blobUrl}
                        title="Vista previa de Auditoría PDF"
                        className="w-full flex-1 bg-slate-100"
                      />
                    </div>
                  </div>
                )}

                {/* Real-Time Auditor Sensitive Topic Notification (on active audit result) */}
                {keywordRigidity.notifyOnSensitiveTopics !== false &&
                  (auditResult.rigidityApplied?.matchedSensitiveAlertKeywords?.length || 0) > 0 && (
                    <div
                      role="alert"
                      className="max-w-5xl mx-auto p-4 bg-blue-50/80 border border-blue-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <BellRing className="w-4 h-4 text-brand-blue shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="font-bold text-slate-900">
                            Alerta Automática para el Auditor · Temas sensibles detectados durante el análisis
                          </div>
                          <p className="text-[11px] text-slate-600">
                            Se identificaron menciones configuradas como sensibles. Haz clic en cualquier término para ubicarlo en la transcripción:
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {auditResult.rigidityApplied?.matchedSensitiveAlertKeywords?.map((kw) => (
                              <button
                                key={`audit-sens-${kw}`}
                                type="button"
                                onClick={() => setChatFilter(kw)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-blue-100/60 border border-blue-300 text-[11px] font-semibold text-brand-blue transition-colors cursor-pointer"
                              >
                                <Search className="w-3 h-3" />
                                <span>{kw}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                {/* Real-Time Glossary Rigidity & Keyword Rules Panel */}
                <div className="max-w-5xl mx-auto">
                  <GlossaryManager
                    glossaryText={glossaryText}
                    onGlossaryChange={setGlossaryText}
                    promosText={promosText}
                    onPromosChange={setPromosText}
                    keywordConfig={keywordRigidity}
                    onKeywordConfigChange={handleKeywordConfigChange}
                    sampleChatText={auditResult.transcribedText || chatText}
                    currentAudit={auditResult}
                    initialOpen={false}
                    initialTab="rules"
                  />
                </div>

                {/* Mandatory 4-Section Senior QA Retention & Promotions Report */}
                <QARetentionReportCard
                  qaReport={auditResult.qaReport}
                  rigidityApplied={auditResult.rigidityApplied}
                  llmProviderUsed={auditResult.llmProviderUsed}
                  onHighlightEvidence={(snippet) => setChatFilter(snippet)}
                />

                {/* Chat Transcript Viewer */}
                {auditResult.transcribedText && (() => {
                  const detectedFromText = detectOperatorFromTranscript(
                    auditResult.transcribedText
                  );
                  const managingOperatorName =
                    detectedFromText ||
                    auditResult.operadorAuditado?.trim() ||
                    'Operador BO';
                  const messages = parseChatTranscript(
                    auditResult.transcribedText,
                    managingOperatorName
                  );
                  const operatorCount = messages.filter((m) => m.speaker === 'Operador').length;
                  const clientCount = messages.filter((m) => m.speaker === 'Cliente').length;
                  const botCount = messages.filter((m) => m.speaker === 'Bot').length;

                  const filteredMessages = messages.filter((msg) => {
                    const matchesSpeaker = speakerFilter === 'TODOS' || msg.speaker === speakerFilter;
                    const matchesText =
                      !chatFilter.trim() ||
                      msg.text.toLowerCase().includes(chatFilter.toLowerCase()) ||
                      msg.speaker.toLowerCase().includes(chatFilter.toLowerCase()) ||
                      (msg.speaker === 'Operador' &&
                        managingOperatorName.toLowerCase().includes(chatFilter.toLowerCase()));
                    return matchesSpeaker && matchesText;
                  });

                  return (
                    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <MessageSquareText className="w-4 h-4 text-brand-blue shrink-0" />
                          <div>
                            <h3 className="text-sm font-semibold text-slate-900">
                              Conversación de Chat Auditada
                            </h3>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              <span className="font-sans">{auditResult.canalAuditado}</span> · {messages.length} mensajes ({operatorCount} {managingOperatorName} · {clientCount} Cliente{botCount > 0 ? ` · ${botCount} Bot` : ''})
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap">
                          <input
                            type="text"
                            placeholder="Buscar en chat..."
                            value={chatFilter}
                            onChange={(e) => setChatFilter(e.target.value)}
                            className="w-44 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                          />

                          <div className="flex items-center bg-slate-200/70 rounded-lg p-0.5">
                            {(['TODOS', 'Operador', 'Cliente', 'Bot'] as const).map((spk) => (
                              <button
                                key={spk}
                                type="button"
                                onClick={() => setSpeakerFilter(spk)}
                                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  speakerFilter === spk
                                    ? 'bg-white text-slate-900 shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {spk === 'Operador' ? managingOperatorName : spk}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="p-5 space-y-3.5 max-h-[500px] overflow-y-auto bg-slate-50/50">
                        {filteredMessages.length === 0 ? (
                          <div className="py-10 text-center text-slate-400 text-xs">
                            No hay mensajes que coincidan con el filtro aplicado.
                          </div>
                        ) : (
                          filteredMessages.map((msg) => {
                            const isOperador = msg.speaker === 'Operador';
                            const isCliente = msg.speaker === 'Cliente';
                            const isBot = msg.speaker === 'Bot';
                            const isPdfHeader =
                              msg.speaker === 'Sistema' &&
                              /^cabecera\s+pdf:/i.test(msg.text.trim());

                            if (isBot || isPdfHeader) {
                              return (
                                <div key={msg.id} className="flex justify-center">
                                  <div className="max-w-2xl w-full bg-slate-100/90 border border-slate-200 rounded-xl px-4 py-3 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                                        {isBot ? (
                                          <Bot className="w-3.5 h-3.5 text-slate-500" />
                                        ) : (
                                          <MessageSquareText className="w-3.5 h-3.5 text-slate-500" />
                                        )}
                                        {isBot ? 'Bot (Asistente Virtual)' : managingOperatorName}
                                      </span>
                                      {msg.timestamp && (
                                        <span className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500">
                                          <Clock className="w-2.5 h-2.5" />
                                          {msg.timestamp}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                                      {renderChatContent(msg.text, chatFilter)}
                                    </div>
                                  </div>
                                </div>
                              );
                            }

                            const isAgentSide = isOperador || msg.speaker === 'Sistema';

                            return (
                              <div
                                key={msg.id}
                                className={`flex ${isAgentSide ? 'justify-end' : 'justify-start'}`}
                              >
                                <div
                                  className={`max-w-[85%] sm:max-w-[76%] rounded-xl border px-4 py-3 space-y-1.5 ${
                                    isAgentSide
                                      ? 'bg-blue-50/75 border-blue-200'
                                      : 'bg-white border-slate-200'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-2">
                                      <div
                                        className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                                          isAgentSide
                                            ? 'bg-brand-blue text-white'
                                            : 'bg-emerald-600 text-white'
                                        }`}
                                      >
                                        {isAgentSide ? (
                                          <Headphones className="w-3.5 h-3.5" />
                                        ) : (
                                          <User className="w-3.5 h-3.5" />
                                        )}
                                      </div>
                                      <span
                                        className={`text-xs font-bold ${
                                          isAgentSide ? 'text-brand-blue' : 'text-emerald-800'
                                        }`}
                                      >
                                        {isAgentSide ? managingOperatorName : 'Cliente'}
                                      </span>
                                    </div>

                                    {msg.timestamp && (
                                      <span className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500">
                                        <Clock className="w-2.5 h-2.5" />
                                        {msg.timestamp}
                                      </span>
                                    )}
                                  </div>

                                  <div className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                                    {renderChatContent(msg.text, chatFilter)}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* System Cross-Check Card (Botmaker + 2 CRMs) */}
                <SystemCrossCheckCard systemCrossCheck={auditResult.systemCrossCheck} />

                {/* Glossary & Inconsistency Card */}
                <GlossaryInconsistencyCard
                  glossaryAnalysis={auditResult.glossaryAnalysis}
                  onHighlightTerm={(term) => setChatFilter(term)}
                />

                {/* Sentiment Heatmap */}
                <div className="min-h-[250px] overflow-hidden">
                  <SentimentHeatmap
                    timeline={auditResult.sentimentTimeline}
                    transcribedText={auditResult.transcribedText}
                  />
                </div>

                {/* Replicated Official Form */}
                <AuditForm audit={auditResult} onUpdate={handleManualAuditUpdate} />

                {/* Trend Chart with new audit */}
                <div className="min-h-[250px] overflow-hidden">
                  <PerformanceTrendChart currentAudit={auditResult} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </main>

      <footer className="py-8 border-t border-slate-200 text-center text-xs text-slate-500">
        AuditIA BO · Auditoría de Chats Operador en BOT (Solicitud de baja)
      </footer>
    </div>
  );
}
