import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Upload,
  FileText,
  Check,
  Download,
  RefreshCw,
  Sparkles,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Tag,
  SlidersHorizontal,
  ShieldAlert,
  Lightbulb,
  Plus,
  X,
  Play,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  FileCheck2,
  BellRing
} from 'lucide-react';
import {
  OFFICIAL_GLOSSARY_BOT,
  OFFICIAL_RETENTION_PROMOS
} from '../constants/officialKnowledgeBase';
import { downloadBlob } from '../utils/fileDownload';
import type { AuditStrictnessMode, ChatAudit, KeywordRigidityConfig } from '../types';
import {
  DEFAULT_AI_SENSITIVITY,
  DEFAULT_CRITICAL_KEYWORDS,
  DEFAULT_IMPROVEMENT_KEYWORDS,
  DEFAULT_SENSITIVE_ALERT_KEYWORDS,
  DEFAULT_KEYWORD_RIGIDITY,
  RIGIDITY_MODE_PRESETS,
  analyzeTextAgainstKeywords,
  getAiSensitivityProfile,
  sanitizeAiSensitivityThreshold
} from '../utils/rigidityScoring';

export const DEFAULT_GLOSSARY = OFFICIAL_GLOSSARY_BOT;
export const DEFAULT_PROMOS = OFFICIAL_RETENTION_PROMOS;

export const ALTERNATIVE_GLOSSARY_RRSS = `GLOSARIO DE CANALES DIGITALES Y REDES SOCIALES (WHATSAPP / WEBCHAT / RRSS)

1. CANALES AUDITADOS
- WhatsApp IN / OUT / WAme: Mensajes estructurados en párrafos cortos, uso de respuestas rápidas validadas y cierre formal de sesión.
- Webchat: Respuesta ágil en tiempo real, validación de DNI antes de informar estado de cuenta.
- Facebook Messenger, Instagram y Twitter: Tono cercano pero institucional, derivación a canal privado/DM ante datos sensibles (DNI, email, teléfono).

2. SLA BOT OPERADOR
- Primera Respuesta: Máximo 3 minutos.
- Tiempo Promedio de Respuesta: Máximo 5 minutos.
- Cierre por Inactividad: 60 minutos desde el último contacto del usuario.`;

const CRITICAL_PRESETS = [
  'abandono de sesión',
  'promo vencida',
  'omitió deuda',
  'cierre sin transferir',
  'información falsa',
  'clarín digital sin baja',
  'insulto'
];

const IMPROVEMENT_PRESETS = [
  'precio de lista vigente',
  'finalizado el plazo de promoción',
  'no dio baja directa',
  'error de tipeo aislado',
  'variación de saludo',
  'demora mínima puntual'
];

const SENSITIVE_ALERT_PRESETS = [
  'defensa al consumidor',
  'coprec',
  'abogado',
  'carta documento',
  'denuncia legal',
  'fraude',
  'estafa',
  'débito no autorizado',
  'dato bancario',
  'reclamo urgente'
];

interface GlossaryManagerProps {
  glossaryText: string;
  onGlossaryChange: (newGlossaryText: string) => void;
  promosText?: string;
  onPromosChange?: (newPromosText: string) => void;
  keywordConfig?: KeywordRigidityConfig;
  onKeywordConfigChange?: (nextConfig: KeywordRigidityConfig) => void;
  sampleChatText?: string;
  currentAudit?: ChatAudit | null;
  initialOpen?: boolean;
  initialTab?: 'glossary' | 'promos' | 'rules' | 'sensitivity' | 'templates';
}

export const GlossaryManager: React.FC<GlossaryManagerProps> = ({
  glossaryText,
  onGlossaryChange,
  promosText = DEFAULT_PROMOS,
  onPromosChange,
  keywordConfig = DEFAULT_KEYWORD_RIGIDITY,
  onKeywordConfigChange,
  sampleChatText = '',
  currentAudit = null,
  initialOpen = false,
  initialTab = 'glossary'
}) => {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [activeTab, setActiveTab] = useState<
    'glossary' | 'promos' | 'rules' | 'sensitivity' | 'templates'
  >(initialTab);
  const [dragActive, setDragActive] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const [criticalInput, setCriticalInput] = useState('');
  const [improvementInput, setImprovementInput] = useState('');
  const [sensitiveInput, setSensitiveInput] = useState('');
  const [simulatorText, setSimulatorText] = useState('');

  const sensitiveKeywords = keywordConfig.sensitiveAlertKeywords || DEFAULT_SENSITIVE_ALERT_KEYWORDS;
  const notifyOnSensitiveTopics = keywordConfig.notifyOnSensitiveTopics !== false;

  const glossarySizeKb = (new Blob([glossaryText]).size / 1024).toFixed(1);
  const promosSizeKb = (new Blob([promosText]).size / 1024).toFixed(1);

  const isEditingPromos = activeTab === 'promos';
  const currentContent = isEditingPromos ? promosText : glossaryText;

  const activeModeMeta =
    RIGIDITY_MODE_PRESETS[keywordConfig.strictnessMode] || RIGIDITY_MODE_PRESETS.EQUILIBRADA;

  const aiSensitivity = sanitizeAiSensitivityThreshold(keywordConfig.aiSensitivityThreshold);
  const sensitivityProfile = useMemo(
    () => getAiSensitivityProfile(aiSensitivity),
    [aiSensitivity]
  );

  const effectiveFlexibilityMargin = Math.max(
    0,
    Math.min(10, keywordConfig.flexibilityThreshold + sensitivityProfile.flexibilityDelta)
  );

  const reportImpactSimulation = useMemo(() => {
    if (currentAudit) {
      const scorePct = Math.round((currentAudit.overallScore ?? 1) * 100);
      const errores = currentAudit.qaReport?.evaluacionGlosario?.erroresDetectados || [];
      const omCount = errores.filter((e) => {
        const imp = String(e.tipoImpacto || '').toLowerCase();
        return imp.includes('advertencia') || imp.includes('oportunidad de mejora');
      }).length;
      const failCount = errores.filter((e) => {
        const imp = String(e.tipoImpacto || '').toLowerCase();
        return imp.includes('error no crítico');
      }).length;
      const pecCount =
        currentAudit.tuvoCritico === 'Sí' ||
        errores.some((e) => String(e.tipoImpacto || '').toUpperCase().includes('PEC'))
          ? Math.max(
              1,
              errores.filter((e) => String(e.tipoImpacto || '').toUpperCase().includes('PEC')).length
            )
          : 0;

      return {
        isRealAudit: true,
        dictamen:
          currentAudit.qaReport?.dictamenFinal ||
          (pecCount > 0 ? 'Reprobado (PEC)' : scorePct >= 85 ? 'Aprobado' : 'Reprobado'),
        scorePct,
        omCount,
        failCount,
        pecCount,
        impactSummary:
          pecCount > 0
            ? 'La auditoría actual presenta Error Crítico (PEC), anulando el puntaje final (0%).'
            : failCount > 0
              ? `Con umbral ${aiSensitivity.toFixed(2)}: ${failCount} descuento(s) de Calidad y ${omCount} sugerencia(s) OM sin descuento.`
              : omCount > 0
                ? `Con umbral ${aiSensitivity.toFixed(2)}: ${omCount} desvío(s) absorbido(s) como Sugerencia / OM sin restar puntos.`
                : 'Cumplimiento pleno: 100% de puntaje sin penalizaciones.'
      };
    }

    // Continuous representative simulation across 0.00 - 1.00
    if (aiSensitivity <= 0.15) {
      return {
        isRealAudit: false,
        dictamen: 'Aprobado',
        scorePct: 100,
        omCount: 5,
        failCount: 0,
        pecCount: 0,
        impactSummary:
          'Umbral muy flexible (≤ 0.15): hasta 5 desvíos leves o zonas grises pasan a Sugerencia/OM sin descontar puntaje; solo errores críticos inequívocos reprueban.'
      };
    }
    if (aiSensitivity <= 0.35) {
      return {
        isRealAudit: false,
        dictamen: 'Aprobado',
        scorePct: 95,
        omCount: 4,
        failCount: 1,
        pecCount: 0,
        impactSummary:
          'Sensibilidad baja (0.16–0.35): prioriza Sugerencias/OM en redacción, saludo y precio de lista; solo descuenta desvíos claros de proceso.'
      };
    }
    if (aiSensitivity < 0.65) {
      return {
        isRealAudit: false,
        dictamen: 'Aprobado',
        scorePct: 90,
        omCount: 3,
        failCount: 2,
        pecCount: 0,
        impactSummary:
          'Equilibrio QA estándar (0.36–0.64): absorbe el margen configurado como OM sin descuento y penaliza desvíos reales según su peso oficial.'
      };
    }
    if (aiSensitivity < 0.85) {
      return {
        isRealAudit: false,
        dictamen: 'Reprobado',
        scorePct: 80,
        omCount: 1,
        failCount: 4,
        pecCount: 0,
        impactSummary:
          'Sensibilidad exigente (0.65–0.84): restringe el margen OM y convierte desvíos moderados en descuentos directos de Calidad (riesgo de Reprobado < 85%).'
      };
    }
    return {
      isRealAudit: false,
      dictamen: 'Reprobado (PEC)',
      scorePct: 0,
      omCount: 1,
      failCount: 3,
      pecCount: 1,
      impactSummary:
        'Rigor crítico máximo (≥ 0.85): ambigüedades en retención o registro escalan a Error Crítico (PEC · 0%), manteniendo protegidas las excepciones de precio de lista.'
    };
  }, [currentAudit, aiSensitivity]);

  const scenarioClassificationMatrix = useMemo(() => {
    const isStrictPec = aiSensitivity >= 0.85;
    const isDemanding = aiSensitivity >= 0.65;
    const isFlexible = aiSensitivity <= 0.35;

    return [
      {
        scenario: 'Omisión cláusula "precio de lista vigente"',
        classification: 'Sugerencia / OM (0 pts)',
        tone: 'amber' as const,
        note: 'Regla protegida: nunca marca Incorrecto ni PEC.'
      },
      {
        scenario: 'Variación de saludo o tilde/tipeo aislado',
        classification:
          aiSensitivity >= 0.9 ? 'Fallo Calidad (-5 pts)' : 'Sugerencia / OM (0 pts)',
        tone: aiSensitivity >= 0.9 ? ('rose' as const) : ('emerald' as const),
        note:
          aiSensitivity >= 0.9
            ? 'Con ≥ 0.90 aplica tolerancia cero en forma.'
            : 'Absorbido como advertencia formativa sin descuento.'
      },
      {
        scenario: 'Resumen incompleto o demora puntual SLA',
        classification: isDemanding
          ? 'Fallo Calidad (-5 pts)'
          : isFlexible
            ? 'Sugerencia / OM (0 pts)'
            : 'OM si hay margen (-0/-5)',
        tone: isDemanding ? ('rose' as const) : ('amber' as const),
        note: isDemanding
          ? 'Descuenta peso completo en Calidad.'
          : 'Depende del margen de flexibilidad activo.'
      },
      {
        scenario: 'Ambigüedad en oferta o cierre sin detalle claro',
        classification: isStrictPec
          ? 'Escala a PEC (0%)'
          : isDemanding
            ? 'Fallo Proceso (-15 pts)'
            : 'Sugerencia / OM (0 pts)',
        tone: isStrictPec ? ('rose' as const) : isDemanding ? ('amber' as const) : ('emerald' as const),
        note: isStrictPec
          ? 'Rigor ≥ 0.85 clasifica dudas graves en Resolución/Sistemas como PEC.'
          : 'Evita falsos PEC ante falta de evidencia categórica.'
      }
    ];
  }, [aiSensitivity]);

  const simulatorMatches = useMemo(() => {
    const textToTest = simulatorText.trim() || sampleChatText.trim();
    if (!textToTest) {
      return {
        criticalMatches: [],
        improvementMatches: [],
        sensitiveAlertMatches: [],
        usedSample: false
      };
    }
    const result = analyzeTextAgainstKeywords(textToTest, keywordConfig);
    return {
      ...result,
      usedSample: !simulatorText.trim() && Boolean(sampleChatText.trim())
    };
  }, [simulatorText, sampleChatText, keywordConfig]);

  const handleCurrentChange = (nextVal: string) => {
    if (isEditingPromos && onPromosChange) {
      onPromosChange(nextVal);
    } else {
      onGlossaryChange(nextVal);
    }
  };

  const handleFileUpload = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      if (content) {
        handleCurrentChange(content);
        const targetLabel = isEditingPromos ? 'Base de Promociones' : 'Glosario de Calidad';
        setUploadSuccess(
          `"${file.name}" cargado en ${targetLabel} (${(file.size / 1024).toFixed(1)} KB).`
        );
        setTimeout(() => setUploadSuccess(null), 4000);
      }
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const handleDownloadCurrent = () => {
    const blob = new Blob([currentContent], { type: 'text/plain;charset=utf-8' });
    const prefix = isEditingPromos ? 'Base_Promociones_Retencion_01102026' : 'Glosario_Calidad_BOT';
    downloadBlob(blob, `${prefix}_${new Date().toISOString().split('T')[0]}.txt`);
  };

  const handleResetCurrent = () => {
    if (activeTab === 'rules') {
      onKeywordConfigChange?.({
        ...keywordConfig,
        criticalKeywords: [...DEFAULT_CRITICAL_KEYWORDS],
        improvementKeywords: [...DEFAULT_IMPROVEMENT_KEYWORDS],
        sensitiveAlertKeywords: [...DEFAULT_SENSITIVE_ALERT_KEYWORDS],
        notifyOnSensitiveTopics: true,
        strictnessMode: 'EQUILIBRADA',
        flexibilityThreshold: 3
      });
      return;
    }
    if (activeTab === 'sensitivity') {
      onKeywordConfigChange?.({
        ...keywordConfig,
        aiSensitivityThreshold: DEFAULT_AI_SENSITIVITY
      });
      return;
    }
    if (isEditingPromos && onPromosChange) {
      onPromosChange(DEFAULT_PROMOS);
    } else {
      onGlossaryChange(DEFAULT_GLOSSARY);
    }
  };

  const addKeywords = (
    target: 'criticalKeywords' | 'improvementKeywords' | 'sensitiveAlertKeywords',
    rawInput: string
  ) => {
    if (!onKeywordConfigChange) return;
    const candidates = rawInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (candidates.length === 0) return;

    const existing =
      target === 'sensitiveAlertKeywords'
        ? sensitiveKeywords
        : keywordConfig[target];
    const existingLower = new Set(existing.map((k) => k.toLowerCase()));
    const nextList = [...existing];
    for (const c of candidates) {
      if (!existingLower.has(c.toLowerCase())) {
        existingLower.add(c.toLowerCase());
        nextList.push(c);
      }
    }

    if (target === 'sensitiveAlertKeywords') {
      onKeywordConfigChange({
        ...keywordConfig,
        sensitiveAlertKeywords: nextList
      });
      setSensitiveInput('');
      return;
    }

    // Ensure a keyword isn't duplicated between critical vs improvement buckets
    const opposite: 'criticalKeywords' | 'improvementKeywords' =
      target === 'criticalKeywords' ? 'improvementKeywords' : 'criticalKeywords';
    const addedLower = new Set(candidates.map((c) => c.toLowerCase()));
    const filteredOpposite = keywordConfig[opposite].filter(
      (k) => !addedLower.has(k.toLowerCase())
    );

    onKeywordConfigChange({
      ...keywordConfig,
      [target]: nextList,
      [opposite]: filteredOpposite
    });

    if (target === 'criticalKeywords') setCriticalInput('');
    else setImprovementInput('');
  };

  const removeKeyword = (
    target: 'criticalKeywords' | 'improvementKeywords' | 'sensitiveAlertKeywords',
    keywordToRemove: string
  ) => {
    if (!onKeywordConfigChange) return;
    if (target === 'sensitiveAlertKeywords') {
      onKeywordConfigChange({
        ...keywordConfig,
        sensitiveAlertKeywords: sensitiveKeywords.filter((k) => k !== keywordToRemove)
      });
      return;
    }
    onKeywordConfigChange({
      ...keywordConfig,
      [target]: keywordConfig[target].filter((k) => k !== keywordToRemove)
    });
  };

  const handleToggleSensitiveNotifications = () => {
    if (!onKeywordConfigChange) return;
    onKeywordConfigChange({
      ...keywordConfig,
      notifyOnSensitiveTopics: !notifyOnSensitiveTopics
    });
  };

  const handleModeChange = (mode: AuditStrictnessMode) => {
    if (!onKeywordConfigChange) return;
    onKeywordConfigChange({
      ...keywordConfig,
      strictnessMode: mode,
      flexibilityThreshold: RIGIDITY_MODE_PRESETS[mode].threshold
    });
  };

  const handleThresholdChange = (threshold: number) => {
    if (!onKeywordConfigChange) return;
    const clamped = Math.max(0, Math.min(10, threshold));
    const derivedMode: AuditStrictnessMode =
      clamped === 0 ? 'ESTRICTA' : clamped >= 5 ? 'FLEXIBLE' : 'EQUILIBRADA';
    onKeywordConfigChange({
      ...keywordConfig,
      strictnessMode: derivedMode,
      flexibilityThreshold: clamped
    });
  };

  const handleSensitivityChange = (nextVal: number) => {
    if (!onKeywordConfigChange) return;
    onKeywordConfigChange({
      ...keywordConfig,
      aiSensitivityThreshold: sanitizeAiSensitivityThreshold(nextVal)
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden transition-colors">
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="px-5 py-3.5 bg-slate-50/70 hover:bg-slate-100/70 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Glosario y Reglas
            </h3>
            <p className="text-xs text-slate-500">
              Matrices WA OUT / IN / ME (01.10.2026), Glosario BOT, palabras clave y Sensibilidad IA (0.0 – 1.0)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 text-xs text-slate-500 flex-wrap">
          <span className="font-mono tabular-nums">
            Glosario {glossarySizeKb} KB · Promos {promosSizeKb} KB
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-700">
            Rigidez: {keywordConfig.strictnessMode} ({keywordConfig.criticalKeywords.length} PEC ·{' '}
            {keywordConfig.improvementKeywords.length} OM ·{' '}
            {notifyOnSensitiveTopics ? `${sensitiveKeywords.length} Alertas` : 'Alertas OFF'})
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen(true);
              setActiveTab('sensitivity');
            }}
            title="Abrir pestaña de Sensibilidad del Umbral IA (0.0 a 1.0)"
            className="px-2.5 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100/80 border border-blue-200 text-[11px] font-mono font-semibold text-brand-blue tabular-nums cursor-pointer transition-colors"
          >
            Sensibilidad IA: {aiSensitivity.toFixed(2)}
          </button>
          <button
            type="button"
            aria-label={isOpen ? 'Contraer configuración de glosario y reglas' : 'Expandir configuración de glosario y reglas'}
            className="p-1 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/60 transition-colors"
          >
            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="p-5 bg-white space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab('glossary')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'glossary'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5 inline mr-1.5" />
                Glosario de Calidad BOT
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('promos')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'promos'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Tag className="w-3.5 h-3.5 inline mr-1.5 text-brand-blue" />
                Base Promociones (Completa)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('rules')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'rules'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 inline mr-1.5 text-rose-600" />
                Reglas y Alertas ({keywordConfig.criticalKeywords.length + keywordConfig.improvementKeywords.length + sensitiveKeywords.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sensitivity')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'sensitivity'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Gauge className="w-3.5 h-3.5 inline mr-1.5 text-brand-blue" />
                Sensibilidad IA ({aiSensitivity.toFixed(2)})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('templates')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'templates'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 inline mr-1.5 text-amber-600" />
                Plantillas
              </button>
            </div>

            {activeTab !== 'templates' && (
              <div className="flex items-center gap-2">
                {activeTab !== 'rules' && activeTab !== 'sensitivity' && (
                  <button
                    type="button"
                    onClick={handleDownloadCurrent}
                    className="px-3 py-1.5 bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    Descargar TXT
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetCurrent}
                  className="px-3 py-1.5 bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                  {activeTab === 'rules'
                    ? 'Restablecer Reglas'
                    : activeTab === 'sensitivity'
                      ? 'Restablecer 0.50'
                      : 'Restablecer Oficial'}
                </button>
              </div>
            )}
          </div>

          {uploadSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-medium flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{uploadSuccess}</span>
            </div>
          )}

          {activeTab === 'sensitivity' ? (
            <div className="space-y-5">
              {/* Threshold Slider & Quick Calibration Presets */}
              <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Gauge className="w-4 h-4 text-brand-blue shrink-0" />
                      Sensibilidad del Umbral de IA (0.00 a 1.00)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Calibra cómo clasifica la IA las zonas grises entre Error Crítico (PEC · 0%) y Sugerencia de Mejora (OM · Sin descuento).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-md border text-xs font-mono font-bold tabular-nums ${
                        sensitivityProfile.level === 'ESTRICTA'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : sensitivityProfile.level === 'FLEXIBLE'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-blue-50 border-blue-200 text-brand-blue'
                      }`}
                    >
                      {aiSensitivity.toFixed(2)} · {sensitivityProfile.level}
                    </span>
                  </div>
                </div>

                {/* Preset Buttons */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      value: 0.2,
                      title: '0.20 · Priorizar Sugerencias (OM)',
                      desc: 'Minimiza falsos PEC; dudas y desvíos menores van a Oportunidad de Mejora sin descuento.'
                    },
                    {
                      value: 0.5,
                      title: '0.50 · Equilibrado (Estándar QA)',
                      desc: 'Balance óptimo entre cumplimiento comercial PEC y flexibilidad en redacción/calidad.'
                    },
                    {
                      value: 0.85,
                      title: '0.85 · Rigor Crítico (PEC)',
                      desc: 'Máxima sensibilidad ante omisiones o ambigüedades; escala desvíos límite a Fallo / PEC.'
                    }
                  ].map((preset) => {
                    const isClose = Math.abs(aiSensitivity - preset.value) < 0.04;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => handleSensitivityChange(preset.value)}
                        className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                          isClose
                            ? 'bg-white border-brand-blue ring-1 ring-brand-blue/20'
                            : 'bg-white/70 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-900">{preset.title}</span>
                          {isClose && <Check className="w-3.5 h-3.5 text-brand-blue shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 leading-relaxed">{preset.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Continuous 0.00 - 1.00 Range Slider + Exact Input */}
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                    <span>0.00 (Máx. Sugerencias / OM)</span>
                    <div className="flex items-center gap-2">
                      <label htmlFor="ai-sensitivity-number" className="text-slate-700 font-semibold">
                        Umbral exacto:
                      </label>
                      <input
                        id="ai-sensitivity-number"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={aiSensitivity}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          if (!Number.isNaN(parsed)) {
                            handleSensitivityChange(parsed);
                          }
                        }}
                        className="w-20 px-2 py-1 rounded-md border border-slate-300 bg-white font-mono font-bold text-slate-900 text-xs text-center tabular-nums outline-none focus:border-brand-blue"
                      />
                    </div>
                    <span>1.00 (Máx. Rigor Crítico / PEC)</span>
                  </div>
                  <input
                    id="ai-sensitivity-slider"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={aiSensitivity}
                    onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                    className="w-full accent-brand-blue cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-slate-500 px-0.5">
                    {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
                      <button
                        key={tick}
                        type="button"
                        onClick={() => handleSensitivityChange(tick)}
                        className={`px-1.5 py-0.5 rounded hover:bg-slate-200/70 transition-colors cursor-pointer ${
                          Math.abs(aiSensitivity - tick) < 0.03
                            ? 'font-bold text-brand-blue bg-blue-50'
                            : ''
                        }`}
                      >
                        {tick.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Visual Tendency Spectrum */}
              <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h5 className="text-xs font-bold text-slate-900">
                    Distribución Visual en Zonas Grises (OM vs. Calidad vs. PEC)
                  </h5>
                  <span className="text-[11px] text-slate-500">{sensitivityProfile.label}</span>
                </div>

                <div className="h-3.5 w-full rounded-md overflow-hidden flex border border-slate-200 bg-slate-100">
                  <div
                    style={{ width: `${sensitivityProfile.omSharePct}%` }}
                    className="bg-emerald-500 transition-all duration-200"
                    title={`Sugerencias / OM sin descuento: ${sensitivityProfile.omSharePct}%`}
                  />
                  <div
                    style={{ width: `${sensitivityProfile.qualityPenaltySharePct}%` }}
                    className="bg-amber-400 transition-all duration-200"
                    title={`Desvíos parciales de Calidad: ${sensitivityProfile.qualityPenaltySharePct}%`}
                  />
                  <div
                    style={{ width: `${sensitivityProfile.criticalRiskSharePct}%` }}
                    className="bg-rose-500 transition-all duration-200"
                    title={`Escalamiento a Error Crítico (PEC): ${sensitivityProfile.criticalRiskSharePct}%`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 shrink-0" />
                    <span>
                      Sugerencia / OM (0 pts):{' '}
                      <strong className="font-mono tabular-nums">
                        {sensitivityProfile.omSharePct}%
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 shrink-0" />
                    <span>
                      Fallo Calidad (descuento):{' '}
                      <strong className="font-mono tabular-nums">
                        {sensitivityProfile.qualityPenaltySharePct}%
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 shrink-0" />
                    <span>
                      Escalamiento Crítico PEC:{' '}
                      <strong className="font-mono tabular-nums">
                        {sensitivityProfile.criticalRiskSharePct}%
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Concrete Visual Feedback on Final Report */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Zonas Grises y Criterio IA</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {sensitivityProfile.grayZoneBehavior}
                  </p>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Excepciones protegidas (frase de precio de lista vigente y seguir gestión ante insistencia) permanecen siempre fuera de PEC.
                  </p>
                </div>

                <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <SlidersHorizontal className="w-4 h-4 text-brand-blue shrink-0" />
                    <span>Efecto en Margen y Dictamen</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {sensitivityProfile.dictamenTendency}
                  </p>
                  <div className="pt-1 flex items-center justify-between text-[11px] font-mono text-slate-700 border-t border-slate-200">
                    <span>Margen efectivo OM:</span>
                    <strong>{effectiveFlexibilityMargin} advert. max.</strong>
                  </div>
                </div>

                <div
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    reportImpactSimulation.pecCount > 0 ||
                    reportImpactSimulation.dictamen.toLowerCase().includes('reprobado')
                      ? 'bg-rose-50/50 border-rose-200'
                      : 'bg-emerald-50/50 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <FileCheck2 className="w-4 h-4 text-slate-700 shrink-0" />
                      <span>
                        {reportImpactSimulation.isRealAudit
                          ? 'Impacto en Reporte Activo'
                          : 'Simulación de Reporte Final'}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                        reportImpactSimulation.pecCount > 0 ||
                        reportImpactSimulation.dictamen.toLowerCase().includes('reprobado')
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {reportImpactSimulation.pecCount > 0 ||
                      reportImpactSimulation.dictamen.toLowerCase().includes('reprobado') ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {reportImpactSimulation.dictamen}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center bg-white/80 border border-slate-200/80 rounded-lg p-2">
                    <div>
                      <div className="text-[10px] text-slate-500">Puntaje</div>
                      <div className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                        {reportImpactSimulation.scorePct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Suger. / OM</div>
                      <div className="text-sm font-mono font-bold text-amber-700 tabular-nums">
                        {reportImpactSimulation.omCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">PEC / Fallos</div>
                      <div className="text-sm font-mono font-bold text-rose-700 tabular-nums">
                        {reportImpactSimulation.pecCount}/{reportImpactSimulation.failCount}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {reportImpactSimulation.impactSummary}
                  </p>
                </div>
              </div>

              {/* Dynamic Classification Preview Matrix on Final Report */}
              <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h5 className="text-xs font-bold text-slate-900">
                    Clasificación Proyectada en el Reporte Final según Umbral ({aiSensitivity.toFixed(2)})
                  </h5>
                  <span className="text-[11px] text-slate-500">
                    Impacto directo en Errores Críticos (PEC) vs. Sugerencias de Mejora (OM)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {scenarioClassificationMatrix.map((row) => (
                    <div
                      key={row.scenario}
                      className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">{row.scenario}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap shrink-0 ${
                            row.tone === 'rose'
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : row.tone === 'amber'
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          }`}
                        >
                          {row.classification}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">{row.note}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : activeTab === 'rules' ? (
            <div className="space-y-5">
              {/* Rigidity Mode & Flexibility Threshold */}
              <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-brand-blue" />
                      Rigidez de la Auditoría en Tiempo Real
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ajusta cuántos desvíos menores de calidad se absorben como sugerencia/advertencia sin descontar puntos. Los cambios impactan de inmediato.
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-brand-blue shrink-0">
                    Umbral actual: {keywordConfig.flexibilityThreshold} OM
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(['ESTRICTA', 'EQUILIBRADA', 'FLEXIBLE'] as AuditStrictnessMode[]).map((mode) => {
                    const meta = RIGIDITY_MODE_PRESETS[mode];
                    const selected = keywordConfig.strictnessMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleModeChange(mode)}
                        className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-white border-brand-blue ring-1 ring-brand-blue/20'
                            : 'bg-white/70 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs font-bold text-slate-900">{meta.label}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-brand-blue shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 leading-relaxed">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  <label
                    htmlFor="flexibility-threshold-range"
                    className="text-xs font-medium text-slate-700 whitespace-nowrap"
                  >
                    Umbral personalizado (0 – 10 desvíos menores):
                  </label>
                  <input
                    id="flexibility-threshold-range"
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={keywordConfig.flexibilityThreshold}
                    onChange={(e) => handleThresholdChange(Number(e.target.value))}
                    className="flex-1 accent-brand-blue cursor-pointer"
                  />
                  <span className="text-xs font-mono font-semibold text-slate-800 w-24 text-right tabular-nums">
                    {keywordConfig.flexibilityThreshold === 0
                      ? '0 (Estricta)'
                      : `${keywordConfig.flexibilityThreshold} advert.`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">{activeModeMeta.description}</p>
              </div>

              {/* Critical vs Improvement Keyword Rules */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Critical Keywords */}
                <div className="p-4 bg-rose-50/40 border border-rose-200 rounded-xl space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                        Palabras Clave → Alerta de Error Crítico (PEC · 0%)
                      </h4>
                      <p className="text-[11px] text-rose-800/80 mt-0.5">
                        Si el chat o los hallazgos activan estas palabras clave, la auditoría escala a Error Crítico (sin flexibilidad).
                      </p>
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-rose-700 shrink-0">
                      {keywordConfig.criticalKeywords.length} activas
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={criticalInput}
                      onChange={(e) => setCriticalInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addKeywords('criticalKeywords', criticalInput);
                        }
                      }}
                      placeholder="Ej. abandono de sesión, promo vencida..."
                      className="flex-1 px-3 py-1.5 bg-white border border-rose-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                    />
                    <button
                      type="button"
                      onClick={() => addKeywords('criticalKeywords', criticalInput)}
                      disabled={!criticalInput.trim()}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {CRITICAL_PRESETS.filter(
                      (p) =>
                        !keywordConfig.criticalKeywords.some(
                          (k) => k.toLowerCase() === p.toLowerCase()
                        )
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addKeywords('criticalKeywords', preset)}
                        className="px-2 py-0.5 rounded-md bg-white border border-rose-200 hover:border-rose-400 text-[11px] text-rose-800 transition-colors cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {keywordConfig.criticalKeywords.length === 0 ? (
                      <span className="text-[11px] text-rose-700/70 italic">
                        Sin palabras clave críticas personalizadas (solo criterios PEC del Glosario).
                      </span>
                    ) : (
                      keywordConfig.criticalKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-100/80 border border-rose-300 text-xs font-medium text-rose-900"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() => removeKeyword('criticalKeywords', kw)}
                            aria-label={`Quitar regla crítica ${kw}`}
                            className="text-rose-700 hover:text-rose-950 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Improvement Suggestion Keywords */}
                <div className="p-4 bg-amber-50/40 border border-amber-200 rounded-xl space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                        Palabras Clave → Sugerencia / Mejora (OM · Sin descuento)
                      </h4>
                      <p className="text-[11px] text-amber-800/80 mt-0.5">
                        Los desvíos asociados a estas frases no se marcan como Incorrecto ni restan puntaje; quedan como Oportunidad de mejora.
                      </p>
                    </div>
                    <span className="text-[11px] font-mono font-semibold text-amber-700 shrink-0">
                      {keywordConfig.improvementKeywords.length} activas
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={improvementInput}
                      onChange={(e) => setImprovementInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addKeywords('improvementKeywords', improvementInput);
                        }
                      }}
                      placeholder="Ej. precio de lista vigente, tipeo aislado..."
                      className="flex-1 px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => addKeywords('improvementKeywords', improvementInput)}
                      disabled={!improvementInput.trim()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {IMPROVEMENT_PRESETS.filter(
                      (p) =>
                        !keywordConfig.improvementKeywords.some(
                          (k) => k.toLowerCase() === p.toLowerCase()
                        )
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => addKeywords('improvementKeywords', preset)}
                        className="px-2 py-0.5 rounded-md bg-white border border-amber-200 hover:border-amber-400 text-[11px] text-amber-900 transition-colors cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {keywordConfig.improvementKeywords.length === 0 ? (
                      <span className="text-[11px] text-amber-800/70 italic">
                        Sin palabras clave de sugerencia configuradas.
                      </span>
                    ) : (
                      keywordConfig.improvementKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100/80 border border-amber-300 text-xs font-medium text-amber-900"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() => removeKeyword('improvementKeywords', kw)}
                            aria-label={`Quitar sugerencia ${kw}`}
                            className="text-amber-700 hover:text-amber-950 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Real-Time Sensitive Topic Alerts Configuration */}
              <div className="p-4 bg-blue-50/40 border border-blue-200 rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <BellRing className="w-4 h-4 text-brand-blue shrink-0" />
                      Alertas Automáticas de Temas Sensibles (Notificación al Auditor en Tiempo Real)
                    </h4>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Detecta y notifica instantáneamente al auditor cuando el chat o el análisis mencionan términos sensibles (legal, fraude, débitos, datos críticos), sin forzar automáticamente Error Crítico.
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[11px] font-mono font-semibold text-brand-blue">
                      {sensitiveKeywords.length} alertas
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifyOnSensitiveTopics}
                      onClick={handleToggleSensitiveNotifications}
                      className={`px-3 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        notifyOnSensitiveTopics
                          ? 'bg-brand-blue text-white border-brand-blue'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {notifyOnSensitiveTopics ? 'Notificaciones: Activas' : 'Notificaciones: Pausadas'}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sensitiveInput}
                    onChange={(e) => setSensitiveInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addKeywords('sensitiveAlertKeywords', sensitiveInput);
                      }
                    }}
                    placeholder="Ej. defensa al consumidor, fraude, carta documento, coprec..."
                    className="flex-1 px-3 py-1.5 bg-white border border-blue-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                  />
                  <button
                    type="button"
                    onClick={() => addKeywords('sensitiveAlertKeywords', sensitiveInput)}
                    disabled={!sensitiveInput.trim()}
                    className="px-3 py-1.5 rounded-lg bg-brand-blue hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Agregar
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {SENSITIVE_ALERT_PRESETS.filter(
                    (p) =>
                      !sensitiveKeywords.some((k) => k.toLowerCase() === p.toLowerCase())
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => addKeywords('sensitiveAlertKeywords', preset)}
                      className="px-2 py-0.5 rounded-md bg-white border border-blue-200 hover:border-brand-blue text-[11px] text-slate-700 hover:text-brand-blue transition-colors cursor-pointer"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {sensitiveKeywords.length === 0 ? (
                    <span className="text-[11px] text-slate-500 italic">
                      Sin palabras clave sensibles configuradas para notificación en vivo.
                    </span>
                  ) : (
                    sensitiveKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-blue-300 text-xs font-medium text-slate-800"
                      >
                        <BellRing className="w-3 h-3 text-brand-blue shrink-0" />
                        <span>{kw}</span>
                        <button
                          type="button"
                          onClick={() => removeKeyword('sensitiveAlertKeywords', kw)}
                          aria-label={`Quitar alerta sensible ${kw}`}
                          className="text-slate-500 hover:text-slate-900 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Real-Time Rule Tester */}
              <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Play className="w-3.5 h-3.5 text-brand-blue" />
                    Prueba en Tiempo Real sobre Texto / Observaciones
                  </h4>
                  {sampleChatText.trim() && (
                    <button
                      type="button"
                      onClick={() => setSimulatorText(sampleChatText)}
                      className="text-[11px] font-semibold text-brand-blue hover:underline cursor-pointer"
                    >
                      Cargar texto del chat ingresado
                    </button>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={simulatorText}
                  onChange={(e) => setSimulatorText(e.target.value)}
                  placeholder="Escribe o pega una frase de prueba para verificar en tiempo real si dispara alerta crítica (PEC), sugerencia (OM) o notificación de tema sensible..."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                />

                {(simulatorText.trim() || sampleChatText.trim()) && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-[11px] text-slate-500">
                      {simulatorMatches.usedSample ? 'Evaluando chat cargado:' : 'Resultado en vivo:'}
                    </span>
                    {simulatorMatches.criticalMatches.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 border border-rose-300 text-rose-900 font-semibold">
                        <ShieldAlert className="w-3 h-3 text-rose-600" />
                        Alerta Crítica PEC: {simulatorMatches.criticalMatches.join(', ')}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">0 alertas críticas</span>
                    )}

                    {simulatorMatches.improvementMatches.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 font-semibold">
                        <Lightbulb className="w-3 h-3 text-amber-600" />
                        Sugerencia OM: {simulatorMatches.improvementMatches.join(', ')}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">0 sugerencias OM</span>
                    )}

                    {simulatorMatches.sensitiveAlertMatches.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 border border-blue-300 text-slate-900 font-semibold">
                        <BellRing className="w-3 h-3 text-brand-blue" />
                        Tema Sensible: {simulatorMatches.sensitiveAlertMatches.join(', ')}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">0 temas sensibles</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : activeTab !== 'templates' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="space-y-4 lg:col-span-1">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={`border border-dashed rounded-xl p-5 text-center transition-colors cursor-pointer bg-slate-50/50 relative ${
                    dragActive
                      ? 'border-brand-blue bg-blue-50/50'
                      : 'border-slate-300 hover:border-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="file"
                    accept=".txt,.csv,.md,.json"
                    onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 text-brand-blue mx-auto flex items-center justify-center mb-2">
                    <Upload className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-semibold text-slate-800">
                    {isEditingPromos
                      ? 'Cargar archivo de Promociones'
                      : 'Cargar archivo de Glosario'}
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Arrastra un archivo .csv, .txt, .md o .json
                  </p>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <HelpCircle className="w-3.5 h-3.5 text-brand-blue" />
                    <span>
                      {isEditingPromos ? 'Reglas de Promociones 01.10.2026' : 'Reglas del Glosario BOT'}
                    </span>
                  </div>
                  {isEditingPromos ? (
                    <ul className="list-disc list-inside text-[11px] space-y-1 text-slate-600">
                      <li>Clarin.com Combo 2/3: 3 obligatorias en WA OUT/IN ($590 → $1220 → $400) y 2 en WA ME ($1220 → $400).</li>
                      <li>Clarín+Olé Digital, Elle Digital (Solo Tarjeta 50% x 4m + Clarín 100%), Olé Digital ($250/$500 x 6m), Diarios y Revistas AGEA Papel y Acciones Digital.</li>
                      <li>Si se omite aclarar "finalizado el plazo abonará precio de lista vigente", se carga como Oportunidad de mejora (sin marcar Incorrecto).</li>
                    </ul>
                  ) : (
                    <ul className="list-disc list-inside text-[11px] space-y-1 text-slate-600">
                      <li>PEC (0% — Sin flexibilidad): Resolución, Registro en Sistemas, Gestión Relacionada y Maltrato.</li>
                      <li>Calidad (100 pts — Criterio flexible): Desvíos menores y omisión de frase precio de lista vigente se cargan como Advertencia / Oportunidad de mejora sin descuento.</li>
                      <li>Baja directa vs. seguir gestión: Ante insistencia &gt;2-3 veces o mención legal/Defensa al Consumidor, dar la baja directa está OK; y si no la da directamente y sigue gestionando, no es crítico (está OK o sugerencia/OM).</li>
                      <li>Clarín Digital descatalogado: Si figura en sistemas, dar de baja Clarín Digital y de alta nuevamente como Clarín.com.</li>
                      <li>SLA BOT: 1ra resp. ≤ 3 min, promedio ≤ 5 min, inactividad 60 min.</li>
                    </ul>
                  )}
                </div>
              </div>

              <div className="lg:col-span-2 space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-slate-700">
                    {isEditingPromos
                      ? 'Base Oficial de Promociones de Retención (Digital, Papel, Combos y Canales)'
                      : 'Glosario Oficial de Calidad BOT (Solicitud de Baja)'}
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Fuente de verdad editable
                  </span>
                </div>
                <textarea
                  value={currentContent}
                  onChange={(e) => handleCurrentChange(e.target.value)}
                  rows={12}
                  readOnly={isEditingPromos && !onPromosChange}
                  className="w-full p-3.5 bg-slate-50/50 border border-slate-200 rounded-xl font-mono text-xs text-slate-800 leading-relaxed focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none transition-colors"
                  placeholder="Contenido de la documentación oficial..."
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => {
                  onGlossaryChange(DEFAULT_GLOSSARY);
                  onPromosChange?.(DEFAULT_PROMOS);
                  setActiveTab('glossary');
                }}
                className="text-left p-4 bg-white border border-slate-200 hover:border-brand-blue rounded-xl cursor-pointer transition-colors group"
              >
                <div className="flex justify-between items-start mb-1.5">
                  <h4 className="text-xs font-semibold text-slate-900 group-hover:text-brand-blue transition-colors">
                    Documentación Oficial Completa (Combos Digital/Papel + Glosario BOT)
                  </h4>
                  <span className="text-[11px] text-brand-blue font-medium">Oficial</span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Restablece el Glosario de Calidad BOT (PEC + 100 pts) y todas las matrices oficiales vigentes (WA OUT/IN/ME 01.10.2026 + Clarín+Olé Digital, Elle Digital, Olé Digital, Clarín/Olé Papel, Revistas Papel y Acciones Digitales).
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  onGlossaryChange(ALTERNATIVE_GLOSSARY_RRSS);
                  setActiveTab('glossary');
                }}
                className="text-left p-4 bg-white border border-slate-200 hover:border-brand-blue rounded-xl cursor-pointer transition-colors group"
              >
                <div className="flex justify-between items-start mb-1.5">
                  <h4 className="text-xs font-semibold text-slate-900 group-hover:text-brand-blue transition-colors">
                    Canales Digitales — Resumen Rápido SLA
                  </h4>
                  <span className="text-[11px] text-slate-500 font-medium">Alternativo</span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Versión resumida para auditorías ágiles de WhatsApp IN/OUT/WAme, Webchat y Redes Sociales.
                </p>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

