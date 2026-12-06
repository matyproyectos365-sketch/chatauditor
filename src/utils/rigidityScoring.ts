import type {
  AuditStrictnessMode,
  KeywordRigidityConfig,
  RigidityAppliedSummary
} from '../types.ts';

export const DEFAULT_CRITICAL_KEYWORDS: string[] = [
  'abandono de sesión',
  'promo vencida',
  'omitió deuda',
  'cierre sin transferir'
];

export const DEFAULT_IMPROVEMENT_KEYWORDS: string[] = [
  'precio de lista vigente',
  'finalizado el plazo de promoción',
  'no dio baja directa',
  'error de tipeo aislado'
];

export const DEFAULT_SENSITIVE_ALERT_KEYWORDS: string[] = [
  'defensa al consumidor',
  'coprec',
  'abogado',
  'carta documento',
  'denuncia legal',
  'fraude',
  'débito no autorizado'
];

export const RIGIDITY_MODE_PRESETS: Record<
  AuditStrictnessMode,
  { label: string; threshold: number; description: string }
> = {
  ESTRICTA: {
    label: 'Estricta (0 OM flexibles)',
    threshold: 0,
    description: 'Cero tolerancia en ítems de calidad: todo desvío descuenta puntaje salvo excepciones expresas.'
  },
  EQUILIBRADA: {
    label: 'Equilibrada (Hasta 3 OM)',
    threshold: 3,
    description: 'Estándar QA: hasta 3 desvíos menores no críticos se registran como advertencia/OM sin descuento.'
  },
  FLEXIBLE: {
    label: 'Flexible (Hasta 6 OM)',
    threshold: 6,
    description: 'Prioriza la resolución y experiencia general; permite hasta 6 desvíos menores como sugerencia.'
  }
};

export const DEFAULT_AI_SENSITIVITY = 0.5;

export const DEFAULT_KEYWORD_RIGIDITY: KeywordRigidityConfig = {
  criticalKeywords: [...DEFAULT_CRITICAL_KEYWORDS],
  improvementKeywords: [...DEFAULT_IMPROVEMENT_KEYWORDS],
  sensitiveAlertKeywords: [...DEFAULT_SENSITIVE_ALERT_KEYWORDS],
  notifyOnSensitiveTopics: true,
  strictnessMode: 'EQUILIBRADA',
  flexibilityThreshold: 3,
  aiSensitivityThreshold: DEFAULT_AI_SENSITIVITY
};

export interface AiSensitivityProfile {
  threshold: number;
  level: 'FLEXIBLE' | 'EQUILIBRADA' | 'ESTRICTA';
  label: string;
  summary: string;
  dictamenTendency: string;
  grayZoneBehavior: string;
  omSharePct: number;
  qualityPenaltySharePct: number;
  criticalRiskSharePct: number;
  flexibilityDelta: number;
}

export function sanitizeAiSensitivityThreshold(raw?: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_AI_SENSITIVITY;
  }
  const clamped = Math.max(0, Math.min(1, raw));
  return Number(clamped.toFixed(2));
}

export function getAiSensitivityProfile(rawThreshold?: number): AiSensitivityProfile {
  const t = sanitizeAiSensitivityThreshold(rawThreshold);

  // Visual spectrum proportions (always sum to 100%)
  const omSharePct = Math.round(Math.max(10, 78 - t * 65));
  const criticalRiskSharePct = Math.round(Math.max(8, 10 + t * 52));
  const qualityPenaltySharePct = Math.max(10, 100 - omSharePct - criticalRiskSharePct);

  if (t <= 0.25) {
    return {
      threshold: t,
      level: 'FLEXIBLE',
      label: 'Sensibilidad Baja · Prioriza Sugerencias (OM)',
      summary:
        'La IA interpreta zonas grises o ambigüedades como Oportunidades de Mejora sin descuento; solo marca PEC ante incumplimientos inequívocos.',
      dictamenTendency:
        'Favorece dictámenes Aprobados con observaciones formativas (+2 OM de margen extra sobre el umbral base).',
      grayZoneBehavior:
        'Dudas menores en retención, redacción o tiempos puntuales pasan a Advertencia / OM (0 pts de descuento).',
      omSharePct,
      qualityPenaltySharePct,
      criticalRiskSharePct,
      flexibilityDelta: 2
    };
  }

  if (t >= 0.75) {
    return {
      threshold: t,
      level: 'ESTRICTA',
      label: 'Sensibilidad Alta · Rigor Crítico (PEC)',
      summary:
        'La IA aplica máxima exigencia ante omisiones o ambigüedades: las inconsistencias moderadas tienden a fallar o escalar a Crítico (PEC).',
      dictamenTendency:
        'Aumenta la probabilidad de Reprobado (PEC) o descuentos en Calidad ante cualquier desvío no justificado.',
      grayZoneBehavior:
        'Reduce la tolerancia en desvíos límite (-2 advertencias del margen) y penaliza inconsistencias moderadas.',
      omSharePct,
      qualityPenaltySharePct,
      criticalRiskSharePct,
      flexibilityDelta: t >= 0.9 ? -3 : -2
    };
  }

  return {
    threshold: t,
    level: 'EQUILIBRADA',
    label: 'Sensibilidad Equilibrada · Estándar QA',
    summary:
      'Balance estándar entre rigurosidad PEC y criterio humano: protege errores críticos reales y absorbe desvíos menores como sugerencia.',
    dictamenTendency:
      'Dictamen balanceado alineado exactamente con el umbral de flexibilidad configurado.',
    grayZoneBehavior:
      'Mantiene tolerancia cero en PEC confirmados y registra desvíos leves aislados como Advertencia / OM.',
    omSharePct,
    qualityPenaltySharePct,
    criticalRiskSharePct,
    flexibilityDelta: 0
  };
}

export interface QualityCriterionMeta {
  block:
    | 'errorNoCritico'
    | 'profesionalismo'
    | 'conocimientoProcesos'
    | 'conocimientoProducto'
    | 'conocimientoSistemas';
  key: string;
  label: string;
  weight: number;
  isSla?: boolean;
}

export const QUALITY_CRITERIA_META: QualityCriterionMeta[] = [
  { block: 'errorNoCritico', key: 'saludoInicial', label: 'Saludo inicial', weight: 5 },
  { block: 'errorNoCritico', key: 'resumen', label: 'Resumen', weight: 5 },
  { block: 'errorNoCritico', key: 'despedida', label: 'Despedida', weight: 5 },
  { block: 'errorNoCritico', key: 'sla', label: 'SLA', weight: 5, isSla: true },
  { block: 'profesionalismo', key: 'predisposicion', label: 'Predisposición', weight: 5 },
  { block: 'profesionalismo', key: 'manejoDeTransaccion', label: 'Manejo de transacción', weight: 2.5 },
  { block: 'profesionalismo', key: 'cordialidad', label: 'Cordialidad', weight: 2.5 },
  { block: 'profesionalismo', key: 'ortografia', label: 'Ortografía', weight: 5 },
  { block: 'profesionalismo', key: 'incitaALaBaja', label: 'Incita a la baja', weight: 5 },
  {
    block: 'conocimientoProcesos',
    key: 'informacionPlazosFacturacion',
    label: 'Información de plazos y facturación',
    weight: 15
  },
  { block: 'conocimientoProcesos', key: 'gestionDeRetencion', label: 'Gestión de retención', weight: 15 },
  { block: 'conocimientoProcesos', key: 'gestionDeResolucion', label: 'Gestión de resolución', weight: 15 },
  { block: 'conocimientoProducto', key: 'informacionDeProducto', label: 'Información de producto', weight: 5 },
  { block: 'conocimientoProducto', key: 'precioDeProducto', label: 'Precio de producto', weight: 5 },
  { block: 'conocimientoSistemas', key: 'webcall', label: 'WebCall', weight: 1.25 },
  { block: 'conocimientoSistemas', key: 'crm', label: 'CRM', weight: 1.25 },
  { block: 'conocimientoSistemas', key: 'whatsapp', label: 'WhatsApp', weight: 1.25 },
  { block: 'conocimientoSistemas', key: 'intranet', label: 'Intranet', weight: 1.25 }
];

const MINOR_DEVIATION_HINT_REGEX =
  /(advertencia|menor|leve|aislad[oa]|variaci[oó]n|natural|sin afectar|no afecta|m[ií]nim[oa]|puntual|redacci[oó]n|tilde|flexible|sugerencia|oportunidad de mejora|precio de lista vigente|finalizado el plazo)/i;

const PRICE_LIST_CLAUSE_REGEX =
  /(finalizado el plazo|precio de lista vigente|cl[aá]usula.{0,25}precio de lista)/i;

const OTHER_CRITICAL_FAILURE_REGEX =
  /(monto incorrecto|promo(?:ci[oó]n)?\s+(?:vencid|err[oó]ne|incorrect|no autorizada)|no ofreci[oó]\s+ninguna herramienta|omiti[oó]\s+carga|no registr[oó]|maltrato|clar[ií]n digital|deuda)/i;

const NOT_DIRECT_CANCEL_REGEX =
  /(no dio la baja directa|no otorg[oó] la baja directa|sigui[oó] (?:intentando|ofreciendo|gestionando)|continu[oó] con la gesti[oó]n|insist[ií][oa]|mencion[oó] defensa|denuncia legal|abogad)/i;

export function normalizeForKeywordMatch(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeKeywordRigidityConfig(
  raw?: Partial<KeywordRigidityConfig> | null
): KeywordRigidityConfig {
  const mode: AuditStrictnessMode =
    raw?.strictnessMode === 'ESTRICTA' ||
    raw?.strictnessMode === 'FLEXIBLE' ||
    raw?.strictnessMode === 'EQUILIBRADA'
      ? raw.strictnessMode
      : DEFAULT_KEYWORD_RIGIDITY.strictnessMode;

  const fallbackThreshold = RIGIDITY_MODE_PRESETS[mode].threshold;
  const threshold =
    typeof raw?.flexibilityThreshold === 'number' && Number.isFinite(raw.flexibilityThreshold)
      ? Math.max(0, Math.min(10, Math.round(raw.flexibilityThreshold)))
      : fallbackThreshold;

  const cleanList = (arr: unknown, fallback: string[]): string[] => {
    if (!Array.isArray(arr)) return [...fallback];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const val = String(item || '').trim();
      const norm = normalizeForKeywordMatch(val);
      if (val.length >= 2 && !seen.has(norm)) {
        seen.add(norm);
        out.push(val);
      }
    }
    return out;
  };

  return {
    criticalKeywords: cleanList(raw?.criticalKeywords, DEFAULT_CRITICAL_KEYWORDS),
    improvementKeywords: cleanList(raw?.improvementKeywords, DEFAULT_IMPROVEMENT_KEYWORDS),
    sensitiveAlertKeywords: cleanList(
      raw?.sensitiveAlertKeywords,
      DEFAULT_SENSITIVE_ALERT_KEYWORDS
    ),
    notifyOnSensitiveTopics:
      typeof raw?.notifyOnSensitiveTopics === 'boolean' ? raw.notifyOnSensitiveTopics : true,
    strictnessMode: mode,
    flexibilityThreshold: threshold,
    aiSensitivityThreshold: sanitizeAiSensitivityThreshold(raw?.aiSensitivityThreshold)
  };
}

function findMatchingKeywords(text: string, keywords: string[]): string[] {
  const normalizedText = normalizeForKeywordMatch(text);
  if (!normalizedText || keywords.length === 0) return [];

  const matched: string[] = [];
  for (const kw of keywords) {
    const normKw = normalizeForKeywordMatch(kw);
    if (!normKw) continue;
    const idx = normalizedText.indexOf(normKw);
    if (idx === -1) continue;

    // Avoid false positive if explicitly negated directly before keyword ("sin <kw>" / "no hubo <kw>")
    const before = normalizedText.slice(Math.max(0, idx - 14), idx);
    if (/(?:sin|no hubo|no presenta|no existe|no se detecta)\s+$/.test(before)) {
      continue;
    }
    matched.push(kw);
  }
  return matched;
}

export function analyzeTextAgainstKeywords(
  text: string,
  config?: Partial<KeywordRigidityConfig> | null
): {
  criticalMatches: string[];
  improvementMatches: string[];
  sensitiveAlertMatches: string[];
} {
  const resolved = sanitizeKeywordRigidityConfig(config);
  return {
    criticalMatches: findMatchingKeywords(text, resolved.criticalKeywords),
    improvementMatches: findMatchingKeywords(text, resolved.improvementKeywords),
    sensitiveAlertMatches: findMatchingKeywords(text, resolved.sensitiveAlertKeywords || [])
  };
}

export function applyQualityFlexibilityAndScoring(
  auditResponse: any,
  rawConfig?: Partial<KeywordRigidityConfig> | null
): { hasCriticalError: boolean; rigiditySummary: RigidityAppliedSummary } {
  const config = sanitizeKeywordRigidityConfig(rawConfig);
  const sensitivityProfile = getAiSensitivityProfile(config.aiSensitivityThreshold);
  const effectiveFlexibilityThreshold = Math.max(
    0,
    Math.min(10, config.flexibilityThreshold + sensitivityProfile.flexibilityDelta)
  );
  const matchedCriticalSet = new Set<string>();
  const matchedImprovementSet = new Set<string>();
  const matchedSensitiveAlertSet = new Set<string>();

  // Scan transcript strictly for sensitive topic alerts (and custom user-defined critical keywords on operator lines),
  // while scanning negative findings/observations/weaknesses/inconsistencies for PEC & OM keyword rules
  // so valid positive operator phrases (e.g., "precio de lista vigente") never trigger false warnings.
  const chatText = String(auditResponse?.transcribedText || '');
  const transcriptKeywordScan = analyzeTextAgainstKeywords(chatText, config);
  transcriptKeywordScan.sensitiveAlertMatches.forEach((kw) => matchedSensitiveAlertSet.add(kw));

  const defaultCriticalNorms = new Set(
    DEFAULT_CRITICAL_KEYWORDS.map((k) => normalizeForKeywordMatch(k))
  );
  const customCriticalOnly = config.criticalKeywords.filter(
    (k) => !defaultCriticalNorms.has(normalizeForKeywordMatch(k))
  );
  if (customCriticalOnly.length > 0 && chatText) {
    const nonClientChatLines = chatText
      .split('\n')
      .filter((line) => !/^(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?(?:cliente|usuario|suscriptor)\s*:/i.test(line.trim()))
      .join(' ');
    findMatchingKeywords(nonClientChatLines, customCriticalOnly).forEach((kw) =>
      matchedCriticalSet.add(kw)
    );
  }

  const extraTextToScan = [
    auditResponse?.qaReport?.resumenGestion,
    auditResponse?.qaReport?.auditoriaPromociones?.justificacion,
    auditResponse?.qaReport?.justificacionDictamen,
    ...(Array.isArray(auditResponse?.coaching?.weaknesses) ? auditResponse.coaching.weaknesses : []),
    ...(Array.isArray(auditResponse?.glossaryAnalysis?.inconsistencies)
      ? auditResponse.glossaryAnalysis.inconsistencies.map(
          (i: any) => `${i?.term || ''} ${i?.detectedUsage || ''} ${i?.explanation || ''}`
        )
      : []),
    ...(Array.isArray(auditResponse?.qaReport?.evaluacionGlosario?.erroresDetectados)
      ? auditResponse.qaReport.evaluacionGlosario.erroresDetectados
          .filter((e: any) => String(e?.tipoImpacto || '').toLowerCase() !== 'cumple')
          .map(
            (e: any) =>
              `${e?.nombreExactoError || ''} ${e?.fragmentoEvidencia || ''} ${e?.justificacionGlosario || ''}`
          )
      : [])
  ]
    .filter(Boolean)
    .join(' ');
  const extraScan = analyzeTextAgainstKeywords(extraTextToScan, config);
  extraScan.criticalMatches.forEach((kw) => matchedCriticalSet.add(kw));
  extraScan.improvementMatches.forEach((kw) => matchedImprovementSet.add(kw));
  extraScan.sensitiveAlertMatches.forEach((kw) => matchedSensitiveAlertSet.add(kw));

  // Guard 1: omitting "finalizado el plazo de promoción abonará precio de lista vigente" is NEVER Incorrecto/PEC
  // Guard 2: continuing management instead of giving direct cancellation is NEVER a Critical Error (PEC)
  const resolucionItem = auditResponse?.errorCritico?.resolucion;
  if (resolucionItem) {
    const resObs = String(resolucionItem.observacion || '').trim();
    const resKwScan = analyzeTextAgainstKeywords(resObs, config);
    resKwScan.improvementMatches.forEach((kw) => matchedImprovementSet.add(kw));
    resKwScan.criticalMatches.forEach((kw) => matchedCriticalSet.add(kw));

    if (resolucionItem.status === 'Incorrecto') {
      if (
        (PRICE_LIST_CLAUSE_REGEX.test(resObs) || resKwScan.improvementMatches.length > 0) &&
        resKwScan.criticalMatches.length === 0 &&
        !OTHER_CRITICAL_FAILURE_REGEX.test(resObs)
      ) {
        resolucionItem.status = 'Correcto';
        resolucionItem.severity = 'OK';
        resolucionItem.observacion =
          'Resolución correcta (la observación se registra como Oportunidad de mejora sin penalizar Resolución).';
        const precioItem = auditResponse?.conocimientoProducto?.precioDeProducto;
        if (precioItem && typeof precioItem === 'object') {
          precioItem.status = 'Correcto';
          precioItem.severity = 'ADVERTENCIA';
          if (!String(precioItem.observacion || '').toLowerCase().includes('oportunidad de mejora')) {
            precioItem.observacion = `[Oportunidad de mejora - Sin descuento] ${resObs}`;
          }
        }
      } else if (NOT_DIRECT_CANCEL_REGEX.test(resObs) && !OTHER_CRITICAL_FAILURE_REGEX.test(resObs)) {
        resolucionItem.status = 'Correcto';
        resolucionItem.severity = 'OK';
        resolucionItem.observacion =
          'Resolución correcta (continuar gestionando en lugar de dar la baja directa no constituye error crítico).';
      }
    } else if (resKwScan.criticalMatches.length > 0) {
      resolucionItem.status = 'Incorrecto';
      resolucionItem.severity = 'FALLO';
    }
  }

  // Enforce critical keyword escalation on critical items
  const criticalRefs = [
    auditResponse?.errorCritico?.resolucion,
    auditResponse?.errorCritico?.registroEnSistemas,
    auditResponse?.errorCritico?.gestionRelacionada,
    auditResponse?.profesionalismo?.maltratoAlCliente
  ];
  for (const crit of criticalRefs) {
    if (crit && typeof crit === 'object') {
      const obs = String(crit.observacion || '');
      const critMatches = findMatchingKeywords(obs, config.criticalKeywords);
      critMatches.forEach((kw) => matchedCriticalSet.add(kw));
      if (critMatches.length > 0 && crit.status !== 'Incorrecto') {
        crit.status = 'Incorrecto';
      }
      crit.severity = crit.status === 'Incorrecto' ? 'FALLO' : 'OK';
    }
  }

  let warningsCount = 0;
  let deductedPoints = 0;
  const warningEntries: Array<{
    nombreExactoError: string;
    tipoImpacto: string;
    puntajeDescontado: string;
    fragmentoEvidencia: string;
    justificacionGlosario: string;
  }> = [];

  const leveInconsistencyTerms = new Set<string>(
    Array.isArray(auditResponse?.glossaryAnalysis?.inconsistencies)
      ? auditResponse.glossaryAnalysis.inconsistencies
          .filter((inc: any) => String(inc?.severity || '').toUpperCase() === 'LEVE')
          .map((inc: any) => String(inc?.term || '').toLowerCase())
      : []
  );

  for (const meta of QUALITY_CRITERIA_META) {
    const item = auditResponse?.[meta.block]?.[meta.key];
    if (!item || typeof item !== 'object') continue;

    const obsText = String(item.observacion || '').trim();
    const rawStatus = String(item.status || 'Correcto');
    if (rawStatus === 'N/A') {
      item.status = 'N/A';
      item.severity = 'OK';
      continue;
    }

    const rawSeverity = String(item.severity || '').toUpperCase();
    const isMarkedIncorrect = meta.isSla
      ? rawStatus !== 'Correcto'
      : rawStatus === 'Incorrecto' || rawStatus.toLowerCase() === 'advertencia';

    const obsCritMatches = findMatchingKeywords(obsText, config.criticalKeywords);
    const obsImpMatches = findMatchingKeywords(obsText, config.improvementKeywords);
    obsCritMatches.forEach((kw) => matchedCriticalSet.add(kw));
    obsImpMatches.forEach((kw) => matchedImprovementSet.add(kw));

    const isPriceListImprovementOpp =
      (PRICE_LIST_CLAUSE_REGEX.test(obsText) || obsImpMatches.length > 0) &&
      obsCritMatches.length === 0 &&
      !OTHER_CRITICAL_FAILURE_REGEX.test(obsText);

    const matchesMinorHint =
      MINOR_DEVIATION_HINT_REGEX.test(obsText) ||
      leveInconsistencyTerms.has(meta.label.toLowerCase());

    const isExplicitWarning =
      rawSeverity === 'ADVERTENCIA' ||
      rawStatus.toLowerCase() === 'advertencia' ||
      obsText.toLowerCase().startsWith('[advertencia') ||
      obsText.toLowerCase().startsWith('[oportunidad de mejora');

    const isLowSensitivityBorderline =
      sensitivityProfile.threshold <= 0.25 &&
      !OTHER_CRITICAL_FAILURE_REGEX.test(obsText) &&
      (matchesMinorHint || isExplicitWarning || meta.weight <= 5);

    const hasRemainingFlexibilityBudget = warningsCount < effectiveFlexibilityThreshold;

    // Critical keyword override: forces failure instead of warning
    if (obsCritMatches.length > 0) {
      item.status = meta.isSla && rawStatus !== 'Correcto' ? rawStatus : 'Incorrecto';
      item.severity = 'FALLO';
      deductedPoints += meta.weight;
      continue;
    }

    // In strict mode or high sensitivity (>= 0.85), borderline non-protected items count as failures
    const strictBlockedBySensitivity =
      sensitivityProfile.threshold >= 0.85 && !isPriceListImprovementOpp && isMarkedIncorrect;

    const shouldConvertToWarning =
      isPriceListImprovementOpp ||
      (!strictBlockedBySensitivity &&
        hasRemainingFlexibilityBudget &&
        (isExplicitWarning ||
          isLowSensitivityBorderline ||
          (isMarkedIncorrect && matchesMinorHint)));

    if (shouldConvertToWarning) {
      warningsCount++;
      item.status = 'Correcto';
      item.severity = 'ADVERTENCIA';
      const targetPrefix = isPriceListImprovementOpp
        ? '[Oportunidad de mejora - Sin descuento]'
        : '[Advertencia - Sin descuento]';
      if (
        !obsText.toLowerCase().startsWith('[advertencia') &&
        !obsText.toLowerCase().startsWith('[oportunidad de mejora')
      ) {
        item.observacion = obsText
          ? `${targetPrefix} ${obsText}`
          : `${targetPrefix} Desvío menor cubierto por umbral de flexibilidad.`;
      }
      warningEntries.push({
        nombreExactoError: meta.label,
        tipoImpacto: isPriceListImprovementOpp
          ? 'Oportunidad de mejora (Calidad)'
          : 'Advertencia (Calidad)',
        puntajeDescontado: '0 pts (Sin descuento)',
        fragmentoEvidencia: '—',
        justificacionGlosario: item.observacion
      });
    } else if (isMarkedIncorrect || (isExplicitWarning && !hasRemainingFlexibilityBudget)) {
      if (!meta.isSla || rawStatus === 'Correcto') {
        item.status = 'Incorrecto';
      }
      item.severity = 'FALLO';
      deductedPoints += meta.weight;
    } else {
      item.status = 'Correcto';
      item.severity = 'OK';
    }
  }

  // If custom critical keywords were triggered anywhere (findings or observations), escalate critical alert
  const triggeredCriticalByKeywords = matchedCriticalSet.size > 0;
  const hasCriticalError =
    triggeredCriticalByKeywords ||
    auditResponse?.errorCritico?.resolucion?.status === 'Incorrecto' ||
    auditResponse?.errorCritico?.registroEnSistemas?.status === 'Incorrecto' ||
    auditResponse?.errorCritico?.gestionRelacionada?.status === 'Incorrecto' ||
    auditResponse?.profesionalismo?.maltratoAlCliente?.status === 'Incorrecto';

  const calculatedScore = hasCriticalError
    ? 0
    : Math.max(0, Math.min(1, Number(((100 - deductedPoints) / 100).toFixed(4))));
  auditResponse.overallScore = calculatedScore;

  const matchedCriticalKeywords = Array.from(matchedCriticalSet);
  const matchedImprovementKeywords = Array.from(matchedImprovementSet);
  const matchedSensitiveAlertKeywords = Array.from(matchedSensitiveAlertSet);

  // Synchronize qaReport impact tags, keyword alerts, warnings, and dictamenFinal
  if (auditResponse.qaReport?.evaluacionGlosario) {
    const existingErrors = Array.isArray(auditResponse.qaReport.evaluacionGlosario.erroresDetectados)
      ? auditResponse.qaReport.evaluacionGlosario.erroresDetectados
      : [];

    const filteredErrors = existingErrors
      .filter(
        (e: any) =>
          !String(e?.nombreExactoError || '').toLowerCase().includes('sin error') &&
          String(e?.tipoImpacto || '').toLowerCase() !== 'cumple'
      )
      .map((e: any) => {
        const matchedWarning = warningEntries.find(
          (w) => w.nombreExactoError.toLowerCase() === String(e?.nombreExactoError || '').toLowerCase()
        );
        if (matchedWarning) {
          return {
            ...e,
            tipoImpacto: matchedWarning.tipoImpacto,
            puntajeDescontado: matchedWarning.puntajeDescontado
          };
        }
        return e;
      });

    for (const w of warningEntries) {
      const alreadyPresent = filteredErrors.some(
        (e: any) =>
          String(e?.nombreExactoError || '').toLowerCase() === w.nombreExactoError.toLowerCase()
      );
      if (!alreadyPresent) {
        filteredErrors.push(w);
      }
    }

    if (triggeredCriticalByKeywords) {
      const kwList = matchedCriticalKeywords.join(', ');
      const alreadyHasKwAlert = filteredErrors.some((e: any) =>
        String(e?.nombreExactoError || '').toLowerCase().includes('alerta crítica por palabra clave')
      );
      if (!alreadyHasKwAlert) {
        filteredErrors.unshift({
          nombreExactoError: 'Alerta Crítica por Palabra Clave',
          tipoImpacto: 'Error Crítico (PEC)',
          puntajeDescontado: 'PEC (Reprueba)',
          fragmentoEvidencia: kwList,
          justificacionGlosario: `Activado por regla personalizada de palabras clave críticas: ${kwList}.`
        });
      }
    }

    if (filteredErrors.length === 0) {
      filteredErrors.push({
        nombreExactoError: 'Sin errores',
        tipoImpacto: 'Cumple',
        puntajeDescontado: '0 pts',
        fragmentoEvidencia: '—',
        justificacionGlosario: 'Cumple con todas las pautas del Glosario de Calidad BOT.'
      });
    }

    auditResponse.qaReport.evaluacionGlosario.erroresDetectados = filteredErrors;

    if (hasCriticalError) {
      auditResponse.qaReport.evaluacionGlosario.tipoImpactoGeneral = 'Error Crítico (PEC)';
      auditResponse.qaReport.dictamenFinal = 'Reprobado (PEC)';
    } else if (deductedPoints > 0) {
      auditResponse.qaReport.evaluacionGlosario.tipoImpactoGeneral = 'Error No Crítico';
      auditResponse.qaReport.dictamenFinal = calculatedScore >= 0.85 ? 'Aprobado' : 'Reprobado';
    } else if (warningsCount > 0 || matchedImprovementKeywords.length > 0) {
      auditResponse.qaReport.evaluacionGlosario.tipoImpactoGeneral =
        warningEntries.some((w) => w.tipoImpacto.includes('Oportunidad de mejora'))
          ? 'Oportunidad de mejora (Calidad)'
          : 'Advertencia (Calidad)';
      auditResponse.qaReport.dictamenFinal = 'Aprobado';
    } else {
      auditResponse.qaReport.evaluacionGlosario.tipoImpactoGeneral = 'Cumple';
      auditResponse.qaReport.dictamenFinal = 'Aprobado';
    }
  }

  const rigiditySummary: RigidityAppliedSummary = {
    strictnessMode: config.strictnessMode,
    flexibilityThreshold: effectiveFlexibilityThreshold,
    aiSensitivityThreshold: sensitivityProfile.threshold,
    matchedCriticalKeywords,
    matchedImprovementKeywords,
    matchedSensitiveAlertKeywords
  };
  auditResponse.rigidityApplied = rigiditySummary;
  auditResponse.tuvoCritico = hasCriticalError ? 'Sí' : 'No';

  return { hasCriticalError, rigiditySummary };
}
