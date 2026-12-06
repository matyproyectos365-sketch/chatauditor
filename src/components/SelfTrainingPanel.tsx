import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Upload,
  FileImage,
  FileText,
  Loader2,
  Plus,
  Pencil,
  Trash2,
  Search,
  Sparkles,
  Power,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  RefreshCw,
  X
} from 'lucide-react';
import type { TrainingChatExample, TrainingVerdict } from '../types';
import { CANALES_AUDITADOS } from '../constants/formOptions';
import { TRAINING_CATEGORIES } from '../utils/trainingExamples';
import {
  detectChannelFromTranscript,
  extractEmailTextFromEml,
  isRawEmlContent
} from '../utils/chatParser';
import { apiFetch } from '../lib/apiFetch';
import { LearningGovernancePanel } from './LearningGovernancePanel';

export interface LearningAuditContext {
  customGlossaryText?: string;
  customPromosText?: string;
  keywordRules?: unknown;
  preferredProvider?: string;
  fallbackToGemini?: boolean;
}

type LearningMeta = Pick<TrainingChatExample, 'aiCriteria' | 'humanCriteria' | 'corrections'>;

interface SelfTrainingPanelProps {
  examples: TrainingChatExample[];
  onChange: (next: TrainingChatExample[]) => void;
  draftPreload?: Partial<TrainingChatExample> | null;
  onClearDraftPreload?: () => void;
  onBudgetRefresh?: () => void;
  /** Glosario, promociones y configuración vigentes, para la prueba de precisión. */
  auditContext?: LearningAuditContext;
  /** El usuario puede aprobar, editar y revertir aprendizajes. */
  canTrain?: boolean;
}

interface PendingDocument {
  fileName: string;
  data: string;
  mimeType: string;
  sourceType: 'PDF' | 'IMAGE';
}

const VERDICT_META: Record<
  TrainingVerdict,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    borderClass: string;
  }
> = {
  APROBADO_OK: {
    label: 'Aprobado (Está OK)',
    shortLabel: 'Aprobado OK',
    badgeClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    borderClass: 'border-emerald-200'
  },
  CON_MEJORAS_OM: {
    label: 'Con Oportunidad de Mejora (OM)',
    shortLabel: 'Con Mejoras (OM)',
    badgeClass: 'bg-amber-50 border-amber-200 text-amber-900',
    borderClass: 'border-amber-200'
  },
  REPROBADO_PEC: {
    label: 'Reprobado / Error Crítico (PEC)',
    shortLabel: 'Reprobado (PEC)',
    badgeClass: 'bg-rose-50 border-rose-200 text-rose-800',
    borderClass: 'border-rose-200'
  }
};

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = (err) => reject(err);
  });

async function safeFetchJson(url: string, init: RequestInit, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await apiFetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.headers || {})
      },
      signal: controller.signal
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { res, data, rawText: text };
  } finally {
    window.clearTimeout(timer);
  }
}

export const SelfTrainingPanel: React.FC<SelfTrainingPanelProps> = ({
  examples,
  onChange,
  draftPreload,
  onClearDraftPreload,
  onBudgetRefresh,
  canTrain = false
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [canalAuditado, setCanalAuditado] = useState<string>(CANALES_AUDITADOS[0]);
  const [category, setCategory] = useState<string>(TRAINING_CATEGORIES[0]);
  const [verdict, setVerdict] = useState<TrainingVerdict>('CON_MEJORAS_OM');
  const [chatTranscript, setChatTranscript] = useState('');
  const [whatIsOk, setWhatIsOk] = useState('');
  const [whatIsNotOk, setWhatIsNotOk] = useState('');
  const [sourceType, setSourceType] = useState<'TEXT' | 'FILE' | 'IMAGE' | 'PDF'>('TEXT');
  // Estados por criterio de la IA y del auditor (solo si el caso vino de una auditoría con IA).
  const [learningMeta, setLearningMeta] = useState<LearningMeta>({});

  const [pendingDocument, setPendingDocument] = useState<PendingDocument | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStage, setExtractStage] = useState('');
  const [extractStatus, setExtractStatus] = useState<'IDLE' | 'SUCCESS' | 'ERROR'>('IDLE');
  const [extractFileName, setExtractFileName] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [verdictFilter, setVerdictFilter] = useState<'TODOS' | TrainingVerdict>('TODOS');
  const [expandedTranscriptIds, setExpandedTranscriptIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!draftPreload) return;
    setEditingId(null);
    setTitle(draftPreload.title || 'Caso importado desde auditoría');
    setCanalAuditado(draftPreload.canalAuditado || CANALES_AUDITADOS[0]);
    setCategory(draftPreload.category || TRAINING_CATEGORIES[0]);
    setVerdict(draftPreload.verdict || 'CON_MEJORAS_OM');
    setChatTranscript(draftPreload.chatTranscript || '');
    setWhatIsOk(draftPreload.whatIsOk || '');
    setWhatIsNotOk(draftPreload.whatIsNotOk || '');
    setSourceType(draftPreload.sourceType || 'TEXT');
    setLearningMeta({
      aiCriteria: draftPreload.aiCriteria,
      humanCriteria: draftPreload.humanCriteria,
      corrections: draftPreload.corrections
    });
    setPendingDocument(null);
    setExtractStatus('IDLE');
    setExtractFileName(null);
    setFormError(null);
    const nCorr = draftPreload.corrections?.length || 0;
    setFeedback(
      nCorr > 0
        ? `Chat pre-cargado desde la auditoría actual con ${nCorr} corrección${nCorr === 1 ? '' : 'es'} tuya${nCorr === 1 ? '' : 's'} a la IA. Revisá el texto y guardalo: la IA va a aprender de esas correcciones.`
        : 'Chat pre-cargado desde la auditoría actual. Ajustá qué está OK y qué no está OK, y guardalo en la base.'
    );
    onClearDraftPreload?.();
  }, [draftPreload, onClearDraftPreload]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCanalAuditado(CANALES_AUDITADOS[0]);
    setCategory(TRAINING_CATEGORIES[0]);
    setVerdict('CON_MEJORAS_OM');
    setChatTranscript('');
    setWhatIsOk('');
    setWhatIsNotOk('');
    setSourceType('TEXT');
    setLearningMeta({});
    setPendingDocument(null);
    setExtractStatus('IDLE');
    setExtractFileName(null);
    setExtractStage('');
    setFormError(null);
  };

  const clearAttachedFile = () => {
    setPendingDocument(null);
    setExtractFileName(null);
    setExtractStatus('IDLE');
    setExtractStage('');
    setSourceType('TEXT');
  };

  const handleLoadSample = () => {
    setEditingId(null);
    setTitle('Retención con omisión de cláusula precio de lista e interrupción de baja');
    setCanalAuditado('WhatsApp IN');
    setCategory('Cláusula Precio de Lista');
    setVerdict('CON_MEJORAS_OM');
    setSourceType('TEXT');
    setLearningMeta({});
    setPendingDocument(null);
    setExtractStatus('IDLE');
    setExtractFileName(null);
    setChatTranscript(
      `[15:10] Cliente: Hola, quiero dar de baja mi combo Clarín.com + 365 porque aumentó.\n` +
        `[15:11] Sabina Muñoz: ¡Buenas tardes! Mi nombre es Sabina Muñoz de 365, gracias por comunicarte. Verifico tu cuenta.\n` +
        `[15:12] Sabina Muñoz: Puedo ofrecerte Clarín.com a $1.220 por 9 meses + 100% en Abono Suscriptor.\n` +
        `[15:13] Cliente: Dale, me sirve, activalo.\n` +
        `[15:14] Sabina Muñoz: Listo, quedó cargado con gestión CTR-90112. ¡Saludos!`
    );
    setWhatIsOk(
      'Saludo cordial identificándose con su nombre, verificó la cuenta, ofreció la promo de retención acorde al canal y registró número de gestión CTR.'
    );
    setWhatIsNotOk(
      'Omitió aclarar "finalizado el plazo de promoción abonará precio de lista vigente". Esto se carga únicamente como Oportunidad de Mejora (OM), sin descontar puntos ni marcar Error Crítico.'
    );
    setFormError(null);
    setFeedback(null);
  };

  const runDocumentExtraction = async (doc: PendingDocument): Promise<string> => {
    setIsExtracting(true);
    setExtractStatus('IDLE');
    setExtractStage(
      doc.sourceType === 'PDF'
        ? 'Enviando PDF para transcripción...'
        : 'Enviando imagen para transcripción...'
    );
    setFormError(null);

    try {
      const payload = JSON.stringify({
        documentData: doc.data,
        documentMimeType: doc.mimeType
      });

      const startAttempt = await safeFetchJson(
        '/api/extract-chat/start',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload
        },
        25000
      );

      let extracted = '';

      if (startAttempt.res.status === 404) {
        // Fallback to synchronous /api/extract-chat with transient retry
        let lastSyncError =
          'No se pudo transcribir el archivo adjunto. Intentá nuevamente.';
        for (let attempt = 0; attempt < 3; attempt++) {
          setExtractStage(
            attempt > 0
              ? `Reintentando transcripción de ${doc.sourceType === 'PDF' ? 'PDF' : 'imagen'} (${attempt + 1}/3)...`
              : doc.sourceType === 'PDF'
                ? 'Transcribiendo PDF con IA...'
                : 'Transcribiendo captura con IA...'
          );
          try {
            const syncAttempt = await safeFetchJson(
              '/api/extract-chat',
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload
              },
              65000
            );
            if (syncAttempt.res.ok && syncAttempt.data?.transcript) {
              extracted = String(syncAttempt.data.transcript);
              break;
            }
            const retryable =
              syncAttempt.res.status === 502 ||
              syncAttempt.res.status === 503 ||
              syncAttempt.res.status === 504 ||
              !syncAttempt.data;
            lastSyncError =
              syncAttempt.data?.error ||
              (retryable
                ? 'El servidor de IA está temporalmente ocupado al leer el archivo.'
                : lastSyncError);
            if (!retryable || attempt === 2) {
              throw new Error(lastSyncError);
            }
          } catch (syncErr: any) {
            if (attempt === 2) {
              throw new Error(syncErr?.message || lastSyncError);
            }
          }
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      } else {
        if (!startAttempt.res.ok || !startAttempt.data?.jobId) {
          throw new Error(
            startAttempt.data?.error ||
              'El servidor no pudo iniciar la extracción del archivo.'
          );
        }

        const jobId = String(startAttempt.data.jobId);
        if (startAttempt.data.stage) {
          setExtractStage(String(startAttempt.data.stage));
        }

        const startedAt = Date.now();
        const maxWaitMs = 95000;
        let pollMs = 1200;
        let hiccups = 0;

        while (Date.now() - startedAt < maxWaitMs) {
          await new Promise((r) => setTimeout(r, pollMs));
          try {
            const poll = await safeFetchJson(
              `/api/extract-chat/status/${encodeURIComponent(jobId)}`,
              { method: 'GET' },
              15000
            );
            if (!poll.data || typeof poll.data !== 'object') {
              hiccups++;
              pollMs = Math.min(4000, Math.round(pollMs * 1.4));
              if (hiccups >= 4) {
                throw new Error('Tiempo de espera agotado al transcribir el archivo.');
              }
              continue;
            }
            hiccups = 0;
            pollMs = 1200;

            if (poll.data.stage) {
              setExtractStage(String(poll.data.stage));
            }
            if (poll.data.status === 'completed' && poll.data.transcript) {
              extracted = String(poll.data.transcript);
              break;
            }
            if (poll.data.status === 'failed') {
              throw new Error(
                poll.data.error || 'No se pudo extraer texto legible del archivo.'
              );
            }
          } catch (pollErr: any) {
            if (pollErr?.message && !pollErr.message.includes('Failed to fetch')) {
              throw pollErr;
            }
            hiccups++;
            if (hiccups >= 4) {
              throw new Error('Se perdió la conexión temporalmente durante la transcripción.');
            }
          }
        }

        if (!extracted) {
          throw new Error('La transcripción del PDF superó el tiempo límite. Reintentá.');
        }
      }

      const trimmed = extracted.trim().slice(0, 8000);
      setChatTranscript(trimmed);
      const detectedChannel = detectChannelFromTranscript(trimmed, doc.fileName);
      if (detectedChannel && (CANALES_AUDITADOS as readonly string[]).includes(detectedChannel)) {
        setCanalAuditado(detectedChannel);
      }
      setExtractStatus('SUCCESS');
      if (!title.trim()) {
        setTitle(doc.fileName.replace(/\.[^.]+$/, '').slice(0, 100));
      }
      onBudgetRefresh?.();
      setFeedback(
        `Chat transcrito desde "${doc.fileName}". Revisá el texto y guardalo en la base.`
      );
      return trimmed;
    } catch (err: any) {
      setExtractStatus('ERROR');
      const msg =
        err?.name === 'AbortError'
          ? 'La extracción tardó demasiado (timeout). Tocá "Reintentar extracción" o pegá el texto manualmente.'
          : err?.message || 'Error al extraer el chat del archivo adjunto.';
      setFormError(msg);
      throw new Error(msg);
    } finally {
      setIsExtracting(false);
      setExtractStage('');
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setFormError(null);
    setFeedback(null);
    setExtractFileName(file.name);
    setExtractStatus('IDLE');

    const lower = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      try {
        const rawText = await file.text();
        const decodedText = isRawEmlContent(rawText) || lower.endsWith('.eml')
          ? extractEmailTextFromEml(rawText)
          : rawText;
        const detectedChannel = detectChannelFromTranscript(decodedText, file.name);
        if (detectedChannel && (CANALES_AUDITADOS as readonly string[]).includes(detectedChannel)) {
          setCanalAuditado(detectedChannel);
        }
        setPendingDocument(null);
        setChatTranscript(decodedText.slice(0, 8000));
        setSourceType('FILE');
        setExtractStatus('SUCCESS');
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 100));
        }
        setFeedback(
          `Texto cargado desde "${file.name}". Ahora indicá qué está OK y qué no está OK.`
        );
      } catch {
        setExtractStatus('ERROR');
        setFormError('No se pudo leer el archivo de texto seleccionado.');
      }
      return;
    }

    if (file.size > 18 * 1024 * 1024) {
      setExtractStatus('ERROR');
      setFormError('El archivo supera el máximo permitido de 18 MB.');
      return;
    }

    const docType: 'PDF' | 'IMAGE' = isPdf ? 'PDF' : 'IMAGE';
    setSourceType(docType);

    try {
      const base64 = await fileToBase64(file);
      const doc: PendingDocument = {
        fileName: file.name,
        data: base64,
        mimeType: isPdf ? 'application/pdf' : file.type,
        sourceType: docType
      };
      setPendingDocument(doc);
      await runDocumentExtraction(doc).catch(() => null);
    } catch {
      setExtractStatus('ERROR');
      setFormError('No se pudo leer el archivo seleccionado.');
    }
  };

  const handleSaveExample = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isExtracting) return;
    setFormError(null);
    setFeedback(null);

    if (!whatIsOk.trim() && !whatIsNotOk.trim()) {
      setFormError('Completá al menos qué está OK o qué NO está OK en este chat.');
      return;
    }

    let resolvedTranscript = chatTranscript.trim();

    // If user already uploaded a PDF/image and clicked Save (e.g. after initial extraction failed or while pending),
    // automatically extract it now before saving!
    if (!resolvedTranscript && pendingDocument) {
      try {
        resolvedTranscript = await runDocumentExtraction(pendingDocument);
      } catch {
        return;
      }
    }

    if (!resolvedTranscript) {
      setFormError('Subí un archivo o pegá la transcripción del chat para entrenar a la IA.');
      return;
    }

    const existingItem = editingId ? examples.find((x) => x.id === editingId) : null;
    const entry: TrainingChatExample = {
      id: existingItem?.id || `TRN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: existingItem?.createdAt || new Date().toISOString(),
      title:
        title.trim() ||
        (pendingDocument ? pendingDocument.fileName.replace(/\.[^.]+$/, '') : `Caso ${category}`),
      canalAuditado,
      verdict,
      category,
      chatTranscript: resolvedTranscript.slice(0, 8000),
      whatIsOk: whatIsOk.trim().slice(0, 1500),
      whatIsNotOk: whatIsNotOk.trim().slice(0, 1500),
      active: existingItem ? existingItem.active : true,
      sourceType,
      ...learningMeta
    };

    const next = editingId
      ? examples.map((item) => (item.id === editingId ? entry : item))
      : [entry, ...examples];

    onChange(next);
    resetForm();
    setFeedback(
      editingId
        ? 'Caso de entrenamiento actualizado y sincronizado con Gemini y Copilot.'
        : 'Caso incorporado a la base de aprendizaje. Ya se aplicará en las próximas auditorías manuales y autónomas.'
    );
  };

  const handleEdit = (item: TrainingChatExample) => {
    setEditingId(item.id);
    setTitle(item.title);
    setCanalAuditado(item.canalAuditado);
    setCategory(item.category);
    setVerdict(item.verdict);
    setChatTranscript(item.chatTranscript);
    setWhatIsOk(item.whatIsOk);
    setWhatIsNotOk(item.whatIsNotOk);
    setSourceType(item.sourceType || 'TEXT');
    setLearningMeta({
      aiCriteria: item.aiCriteria,
      humanCriteria: item.humanCriteria,
      corrections: item.corrections
    });
    setPendingDocument(null);
    setExtractStatus('IDLE');
    setExtractFileName(null);
    setFormError(null);
    setFeedback(`Editando caso "${item.title}".`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleActive = (id: string) => {
    onChange(
      examples.map((item) => (item.id === id ? { ...item, active: !item.active } : item))
    );
  };

  const handleDelete = (id: string) => {
    if (editingId === id) {
      resetForm();
    }
    onChange(examples.filter((item) => item.id !== id));
  };

  const stats = useMemo(() => {
    const activeCount = examples.filter((e) => e.active).length;
    const okCount = examples.filter((e) => e.verdict === 'APROBADO_OK').length;
    const omCount = examples.filter((e) => e.verdict === 'CON_MEJORAS_OM').length;
    const pecCount = examples.filter((e) => e.verdict === 'REPROBADO_PEC').length;
    return { total: examples.length, activeCount, okCount, omCount, pecCount };
  }, [examples]);

  const filteredExamples = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return examples.filter((ex) => {
      if (verdictFilter !== 'TODOS' && ex.verdict !== verdictFilter) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.canalAuditado.toLowerCase().includes(q) ||
        ex.whatIsOk.toLowerCase().includes(q) ||
        ex.whatIsNotOk.toLowerCase().includes(q) ||
        ex.chatTranscript.toLowerCase().includes(q)
      );
    });
  }, [examples, searchQuery, verdictFilter]);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">
            Aprendizaje Supervisado · Base Viva de Casos Reales · Gemini &amp; Copilot API
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Autoalimentación de IA
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
            Subí chats reales (texto, CSV, captura o PDF) e indicá explícitamente qué está OK y qué no está OK. Cada caso activo amplía la base de conocimiento y guía las próximas auditorías manuales y autónomas.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-brand-blue" />
          <span>Cargar ejemplo guía</span>
        </button>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Casos en Base</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            {stats.total}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {stats.activeCount} activos alimentando a la IA
          </div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-emerald-700">Aprobados (OK)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-800 mt-0.5">
            {stats.okCount}
          </div>
          <div className="text-[11px] text-emerald-700/80 mt-0.5">Modelos de buena gestión</div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-amber-800">Con Mejoras (OM)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-900 mt-0.5">
            {stats.omCount}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5">Flexibilidad y sugerencias</div>
        </div>
        <div className="bg-white border border-rose-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-rose-700">Reprobados (PEC)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-800 mt-0.5">
            {stats.pecCount}
          </div>
          <div className="text-[11px] text-rose-700/80 mt-0.5">Errores críticos de referencia</div>
        </div>
      </div>

      <LearningGovernancePanel canTrain={canTrain} />

      <div className="pt-2">
        <h2 className="text-sm font-semibold text-slate-900">Casos generales cargados a mano</h2>
        <p className="text-xs text-slate-600">
          Ejemplos completos que carga un supervisor. Se usan como contexto general (los más parecidos a cada chat); las
          correcciones por criterio van arriba.
        </p>
      </div>

      {/* Intake / Teaching Form */}
      <form
        onSubmit={handleSaveExample}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-brand-blue shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Editar Caso de Entrenamiento' : 'Cargar Nuevo Chat para Entrenar a la IA'}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Cancelar edición</span>
            </button>
          )}
        </div>

        {/* Metadata row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Título o referencia del caso
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej: Baja directa válida tras insistencia / Omisión precio de lista"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Canal del chat
            </label>
            <select
              value={canalAuditado}
              onChange={(e) => setCanalAuditado(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            >
              {CANALES_AUDITADOS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Categoría temática
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            >
              {TRAINING_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Expected verdict selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700">
            Dictamen correcto que debe aprender la IA para este chat
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(['APROBADO_OK', 'CON_MEJORAS_OM', 'REPROBADO_PEC'] as TrainingVerdict[]).map(
              (option) => {
                const meta = VERDICT_META[option];
                const selected = verdict === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setVerdict(option)}
                    className={`px-3.5 py-2.5 rounded-lg border text-left text-xs font-semibold transition-all cursor-pointer flex items-center gap-2 ${
                      selected
                        ? `${meta.badgeClass} ring-2 ring-brand-blue/25`
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {option === 'APROBADO_OK' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    ) : option === 'CON_MEJORAS_OM' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
                    )}
                    <span>{meta.label}</span>
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Chat transcript + File uploader */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                Conversación del chat (pegala o subí archivo / captura / PDF)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {chatTranscript.length}/8000
              </span>
            </div>
            <textarea
              rows={7}
              value={chatTranscript}
              onChange={(e) => setChatTranscript(e.target.value)}
              placeholder="[10:15] Cliente: ...&#10;[10:16] Operador: ...&#10;(Si subiste un PDF o captura, se completará aquí automáticamente al transcribir)"
              className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue resize-y"
            />
          </div>

          <div className="space-y-1.5 flex flex-col">
            <label className="block text-xs font-medium text-slate-700">
              Subir chat desde archivo
            </label>
            <div
              onClick={() => !isExtracting && fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!isExtracting) {
                  void handleFileUpload(e.dataTransfer.files?.[0] || null);
                }
              }}
              className={`flex-1 min-h-[168px] border-2 border-dashed rounded-lg p-4 flex flex-col items-center justify-center text-center transition-colors ${
                isExtracting
                  ? 'border-brand-blue bg-blue-50/40 cursor-wait'
                  : extractStatus === 'ERROR'
                    ? 'border-rose-300 bg-rose-50/40 hover:border-rose-400 cursor-pointer'
                    : extractStatus === 'SUCCESS'
                      ? 'border-emerald-300 bg-emerald-50/30 hover:border-emerald-400 cursor-pointer'
                      : 'border-slate-200 hover:border-brand-blue hover:bg-blue-50/30 cursor-pointer bg-slate-50/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.csv,.json,.eml,.pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  void handleFileUpload(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
              {isExtracting ? (
                <div className="space-y-2 text-brand-blue">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto" />
                  <p className="text-xs font-semibold">
                    {extractStage || 'Extrayendo texto del chat...'}
                  </p>
                  {extractFileName && (
                    <p className="text-[11px] text-slate-500 truncate max-w-[220px]">
                      {extractFileName}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2 w-full">
                  <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
                    {sourceType === 'PDF' ? (
                      <FileText className="w-5 h-5 text-rose-600" />
                    ) : sourceType === 'IMAGE' ? (
                      <FileImage className="w-5 h-5 text-brand-blue" />
                    ) : (
                      <Upload className="w-5 h-5" />
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-700 truncate px-2">
                    {extractFileName
                      ? extractStatus === 'ERROR'
                        ? `Pendiente: ${extractFileName}`
                        : `Cargado: ${extractFileName}`
                      : 'Subí captura, PDF, EML, TXT, CSV o JSON'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {extractStatus === 'ERROR' && pendingDocument
                      ? 'Falló la lectura automática. Tocá Reintentar o guardá para reintentar.'
                      : extractStatus === 'SUCCESS'
                        ? 'Chat listo. Podés reemplazarlo o editar el texto.'
                        : 'Las imágenes y PDFs se transcriben automáticamente'}
                  </p>

                  {(pendingDocument || extractFileName) && (
                    <div
                      className="flex items-center justify-center gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {pendingDocument && (
                        <button
                          type="button"
                          onClick={() => void runDocumentExtraction(pendingDocument).catch(() => null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:border-brand-blue text-[11px] font-semibold text-brand-blue cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{extractStatus === 'ERROR' ? 'Reintentar PDF' : 'Re-transcribir'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={clearAttachedFile}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 hover:border-rose-300 text-[11px] font-medium text-rose-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Quitar</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* What is OK vs What is NOT OK */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>¿Qué está OK en este chat?</span>
            </label>
            <textarea
              rows={4}
              value={whatIsOk}
              onChange={(e) => setWhatIsOk(e.target.value)}
              placeholder="Ej: Saludó por su nombre, ofreció la promoción escalonada correcta, o dio la baja directa tras >2 insistencias del cliente sin penalización."
              className="w-full p-3 bg-emerald-50/40 border border-emerald-200 rounded-lg text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
              <XCircle className="w-3.5 h-3.5 text-rose-600" />
              <span>¿Qué NO está OK / Qué corregir?</span>
            </label>
            <textarea
              rows={4}
              value={whatIsNotOk}
              onChange={(e) => setWhatIsNotOk(e.target.value)}
              placeholder="Ej: Omitió la frase 'finalizado el plazo de promoción abonará precio de lista vigente' (cargar como Oportunidad de Mejora, no como PEC) o no registró CTR en sistema."
              className="w-full p-3 bg-rose-50/40 border border-rose-200 rounded-lg text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-y"
            />
          </div>
        </div>

        {formError && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>{formError}</span>
            {pendingDocument && !isExtracting && (
              <button
                type="button"
                onClick={() => void runDocumentExtraction(pendingDocument).catch(() => null)}
                className="px-3 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reintentar extracción de PDF
              </button>
            )}
          </div>
        )}

        {feedback && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {feedback}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            Los casos marcados como <strong className="text-slate-700">Activos</strong> se envían automáticamente como ejemplos supervisados tanto a <strong className="text-slate-700">Gemini</strong> como a <strong className="text-slate-700">Copilot API</strong> y se incluyen en el Backup BKCP.
          </p>
          <button
            type="submit"
            disabled={isExtracting}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-brand-blue hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            {isExtracting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{extractStage || 'Extrayendo PDF...'}</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>
                  {editingId
                    ? 'Guardar cambios en la base'
                    : !chatTranscript.trim() && pendingDocument
                      ? 'Transcribir PDF y agregar a la base'
                      : 'Agregar a la base de aprendizaje'}
                </span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Trained Knowledge Base List */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Base de Chats Entrenados ({filteredExamples.length})
            </h2>
            <p className="text-xs text-slate-500">
              Podés activar/pausar, editar o eliminar cualquier criterio aprendido en tiempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar caso, regla o chat..."
                className="pl-8 pr-3 py-1.5 w-52 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:border-brand-blue"
              />
            </div>

            <select
              value={verdictFilter}
              onChange={(e) => setVerdictFilter(e.target.value as 'TODOS' | TrainingVerdict)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:border-brand-blue"
            >
              <option value="TODOS">Todos los dictámenes</option>
              <option value="APROBADO_OK">Solo Aprobados (OK)</option>
              <option value="CON_MEJORAS_OM">Solo Con Mejoras (OM)</option>
              <option value="REPROBADO_PEC">Solo Reprobados (PEC)</option>
            </select>
          </div>
        </div>

        {filteredExamples.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <BookOpenCheck className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              {examples.length === 0
                ? 'Todavía no cargaste chats de autoalimentación.'
                : 'Ningún caso coincide con el filtro actual.'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Subí tu primer chat arriba o hacé clic en "Cargar ejemplo guía" para enseñarle a la IA exactamente qué aprobar, qué marcar como oportunidad de mejora y qué reprobar.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredExamples.map((item) => {
              const meta = VERDICT_META[item.verdict];
              const isExpanded = Boolean(expandedTranscriptIds[item.id]);
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    item.active
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50/70 border-slate-200 opacity-75'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700">
                          {item.canalAuditado}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                          {item.category}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 truncate">{item.title}</h3>
                      <p className="text-[11px] font-mono text-slate-400">
                        Cargado: {new Date(item.createdAt).toLocaleString('es-AR')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          item.active
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100/70'
                            : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200/70'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{item.active ? 'Activo en Base' : 'Pausado'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEdit(item)}
                        title="Editar caso"
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Eliminar caso"
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {item.corrections && item.corrections.length > 0 && (
                    <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-1">
                      <div className="text-[11px] font-bold text-indigo-800">
                        Correcciones del auditor a la IA ({item.corrections.length})
                      </div>
                      <ul className="text-xs text-slate-800 leading-relaxed space-y-0.5">
                        {item.corrections.map((c) => (
                          <li key={c.key}>
                            <span className="font-semibold">{c.label}:</span> IA "{c.aiStatus}" → auditor "{c.humanStatus}"
                            {c.humanNote ? <span className="text-slate-600"> · {c.humanNote}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* OK vs Not OK side-by-side */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-1">
                      <div className="text-[11px] font-bold text-emerald-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Está OK</span>
                      </div>
                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                        {item.whatIsOk || '— Sin observaciones positivas especificadas —'}
                      </p>
                    </div>

                    <div className="p-3 rounded-lg bg-rose-50/60 border border-rose-200 space-y-1">
                      <div className="text-[11px] font-bold text-rose-800 flex items-center gap-1">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>No está OK / A corregir</span>
                      </div>
                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                        {item.whatIsNotOk || '— Sin desvíos o errores señalados —'}
                      </p>
                    </div>
                  </div>

                  {/* Transcript toggle */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTranscriptIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id]
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:underline cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Ocultar transcripción del chat</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Ver transcripción del chat ({item.chatTranscript.length} caracteres)</span>
                        </>
                      )}
                    </button>

                    {isExpanded && (
                      <pre className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-60 overflow-y-auto">
                        {item.chatTranscript}
                      </pre>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
