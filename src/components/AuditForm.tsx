import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  ChatAudit,
  AuditCriterion,
  BinaryStatus,
  RelatedManagementStatus,
  SLAStatus,
  YesNoStatus,
  ChurnRiskLevel
} from '../types';
import {
  OPERADORES_AUDITADOS,
  CANALES_AUDITADOS,
  MOTIVOS_AUDITORIA,
  EMPRESAS_AUDITORAS,
  AUDITORES,
  SLA_OPTIONS,
  YES_NO_OPTIONS,
  CHURN_RISK_OPTIONS
} from '../constants/formOptions';
import {
  computeMonthlyChurnStats,
  deriveTuvoCritico,
  loadStoredAudits,
  saveMonthlyChurnOverride
} from '../utils/auditStorage';
import {
  CheckCircle,
  XCircle,
  MinusCircle,
  Award,
  Lightbulb,
  FileText,
  FileSpreadsheet,
  Copy,
  Check,
  ListChecks,
  UserCheck,
  RefreshCw,
  AlertTriangle,
  HelpCircle,
  MessageSquare,
  ExternalLink
} from 'lucide-react';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';
import { generateAuditPDF } from '../utils/pdfExport';
import { downloadBlob } from '../utils/fileDownload';
import { maskDniForDisplay } from '../utils/piiMask';

const CRITERIA_TOOLTIPS: Record<string, { description: string; impact: string }> = {
  'RESOLUCIÓN': {
    description:
      'Brinda respuesta certera y completa según procedimientos. Excepción: ante insistencia de baja >2-3 veces o mención legal/Defensa al Consumidor, dar la baja directa está OK; si no da la baja directa y sigue gestionando, NO es Error Crítico (está OK o sugerencia/OM).',
    impact: 'Error Crítico (PEC · 0% · Sin flexibilidad)'
  },
  'REGISTRO EN SISTEMAS': {
    description:
      'Registra correctamente la interacción en el CRM con motivo, submotivo y resolución exacta. Si el cliente tiene "Clarín Digital" en sistemas, se debe dar de baja y de alta nuevamente como "Clarín.com" (servicio vigente actual).',
    impact: 'Error Crítico (PEC · 0% · Sin flexibilidad)'
  },
  'GESTIÓN RELACIONADA': {
    description:
      'En BOT: si el cliente tiene deuda, informar monto y medios de pago disponibles. Nota oficial BOT: "Resolver medio de pago a futuro" y "Cambio de efectivo a TC" NO aplican para el BOT.',
    impact: 'Error Crítico (PEC · 0% · Sin flexibilidad)'
  },
  'SALUDO INICIAL': {
    description:
      'Saluda utilizando el speech vigente ("Hola [Nombre], soy [Asesor] de 365..."), se presenta de forma cordial y muestra predisposición (con flexibilidad ante variaciones naturales).',
    impact: 'Calidad · Error No Crítico (5 pts · Criterio flexible)'
  },
  'RESUMEN': {
    description:
      'Realiza un resumen de la gestión al final de la conversación (condiciones acordadas, plazo, impacto, número de gestión) antes de finalizar (con flexibilidad de redacción).',
    impact: 'Calidad · Error No Crítico (5 pts · Criterio flexible)'
  },
  'DESPEDIDA': {
    description:
      'Utiliza el speech de despedida correspondiente agradeciendo el contacto con 365 e invitando a responder la encuesta (criterio flexible si cumple la intención).',
    impact: 'Calidad · Error No Crítico (5 pts · Criterio flexible)'
  },
  'SLA': {
    description:
      'Tiempos oficiales BOT: 1ra respuesta ≤ 3 minutos, tiempo promedio entre respuestas ≤ 5 minutos, cierre por inactividad a los 60 minutos (criterio flexible ante demoras mínimas aisladas).',
    impact: 'Calidad · Error No Crítico (5 pts · Criterio flexible)'
  },
  'PREDISPOSICIÓN': {
    description:
      'Escucha/lee activamente las inquietudes, indaga motivos, contiene al cliente y busca resolver el problema sin evadir respuestas.',
    impact: 'Calidad · Profesionalismo (5 pts · Criterio flexible)'
  },
  'MANEJO DE TRANSACCIÓN': {
    description:
      'Mantiene consistencia de trato, pide y agradece espera, evita connotación negativa y conduce ordenadamente el chat (evaluación flexible orientada a la experiencia).',
    impact: 'Calidad · Profesionalismo (2.5 pts · Criterio flexible)'
  },
  'MALTRATO AL CLIENTE': {
    description:
      'Correcto = Sin maltrato. Incorrecto = Tono brusco, irónico, ofensivo, cortante, falta de respeto o cierre abrupto sin solución.',
    impact: 'Error Crítico (PEC · 0% · Sin flexibilidad)'
  },
  'CORDIALIDAD': {
    description:
      'Trato amable, empático y personalizado adaptado al canal escrito.',
    impact: 'Calidad · Profesionalismo (2.5 pts · Criterio flexible)'
  },
  'ORTOGRAFÍA': {
    description:
      'Redacción correcta y comprensible. Criterio flexible ante errores de tipeo o tilde menores aislados que no afectan la claridad del mensaje.',
    impact: 'Calidad · Profesionalismo (5 pts · Criterio flexible)'
  },
  'INCITA A LA BAJA': {
    description:
      'Correcto = No incita a la baja. Incorrecto = Sugiere, facilita o deriva a la baja sin intentar retener ni agotar las herramientas vigentes.',
    impact: 'Calidad · Profesionalismo (5 pts · Criterio flexible)'
  },
  'INFORMACIÓN DE PLAZOS Y FACTURACIÓN': {
    description:
      'Brinda información correcta sobre fechas de corte, ciclos de facturación, proporcionales, débitos, plazos de baja y acreditaciones.',
    impact: 'Calidad · Conocimiento de Procesos (15 pts · Criterio flexible)'
  },
  'GESTIÓN DE RETENCIÓN': {
    description:
      'Aplica herramientas de la Base 01.10.2026 según canal y segmento. Ante insistencia >2-3 veces o mención legal/Defensa al Consumidor, dar la baja directa está OK; si sigue intentando retener sin dar baja directa, está OK también (a lo sumo sugerencia/OM sin descuento).',
    impact: 'Calidad · Conocimiento de Procesos (15 pts · Criterio flexible)'
  },
  'GESTION DE RESOLUCIÓN': {
    description:
      'Ejecuta correctamente el procedimiento BO de resolución, carga de beneficio/baja o derivación según instructivos vigentes.',
    impact: 'Calidad · Conocimiento de Procesos (15 pts · Criterio flexible)'
  },
  'INFORMACIÓN DE PRODUCTO': {
    description:
      'Informa correctamente los beneficios y alcances de Clarín.com (reemplaza a Clarín Digital descatalogado), Olé, Tarjeta 365 Clásica / Plus y edición papel.',
    impact: 'Calidad · Conocimiento de Producto (5 pts · Criterio flexible)'
  },
  'PRECIO DE PRODUCTO': {
    description:
      'Informa valores y plazos exactos según Base 01.10.2026. Si omite aclarar "finalizado el plazo de promoción abonará el precio de lista vigente", se carga como Oportunidad de mejora (sin marcar Incorrecto).',
    impact: 'Calidad · Conocimiento de Producto (5 pts · Criterio flexible)'
  },
  'WEBCALL': {
    description: 'Uso y carga correcta en Webcall cuando corresponde al procedimiento.',
    impact: 'Calidad · Conocimiento de Sistemas (1.25 pts · Criterio flexible)'
  },
  'CRM': {
    description: 'Consulta correcta y carga adecuada en CRM / Paywall. Recordar: si el cliente figura con Clarín Digital (descatalogado), dar de baja y de alta nuevamente como Clarín.com.',
    impact: 'Calidad · Conocimiento de Sistemas (1.25 pts · Criterio flexible)'
  },
  'WHATSAPP': {
    description: 'Uso correcto de la consola de WhatsApp / Botmaker (etiquetas, respuestas y cierre de sesión).',
    impact: 'Calidad · Conocimiento de Sistemas (1.25 pts · Criterio flexible)'
  },
  'INTRANET': {
    description: 'Alineación con promociones, procedimientos e instructivos vigentes en Intranet.',
    impact: 'Calidad · Conocimiento de Sistemas (1.25 pts · Criterio flexible)'
  }
};

interface AuditFormProps {
  audit: ChatAudit;
  onUpdate?: (updatedAudit: ChatAudit) => void;
  readOnly?: boolean;
}

const isCorrectStatus = (status: string) => status === 'Correcto';
const isNonDeductingStatus = (status: string) => status === 'Correcto' || status === 'N/A';

const StatusIcon = ({ status }: { status: string }) => {
  if (status === 'Correcto') {
    return <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />;
  }
  if (status === 'N/A') {
    return <MinusCircle className="w-4 h-4 text-slate-400 shrink-0" />;
  }
  return <XCircle className="w-4 h-4 text-rose-600 shrink-0" />;
};

const SectionHeader = ({ title, subtitle }: { title: string; subtitle?: string }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
    <h3 className="text-sm font-bold uppercase tracking-wide text-slate-900">{title}</h3>
    {subtitle && <span className="text-xs font-mono tabular-nums text-slate-500">{subtitle}</span>}
  </div>
);

function CriteriaRow<T extends string>({
  label,
  required = true,
  options,
  criteria,
  onStatusChange,
  onObsChange,
  readOnly
}: {
  label: string;
  required?: boolean;
  options: readonly T[];
  criteria: AuditCriterion<T>;
  onStatusChange?: (status: T) => void;
  onObsChange?: (obs: string) => void;
  readOnly?: boolean;
}) {
  const radioName = useId();
  const [showTooltip, setShowTooltip] = useState(false);
  const info = CRITERIA_TOOLTIPS[label];
  const isMultiOption = options.length > 3;

  return (
    <div className="p-4 border border-slate-200 rounded-xl bg-white space-y-3">
      <div className={`flex flex-col ${isMultiOption ? 'gap-3' : 'lg:flex-row lg:items-center justify-between gap-3'}`}>
        <div className="flex items-center gap-2.5 flex-wrap">
          <StatusIcon status={criteria.status} />
          <div
            className="relative inline-flex items-center gap-1.5 cursor-help"
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
          >
            <h4 className="text-sm font-semibold text-slate-900">
              {label}
              {required && <span className="text-rose-600 ml-1">*</span>}
            </h4>
            <HelpCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />

            {showTooltip && info && (
              <div className="absolute left-0 bottom-full mb-2 w-72 p-3 bg-slate-900 text-white rounded-lg border border-slate-700 z-40 pointer-events-none text-xs space-y-1.5">
                <div className="font-semibold text-amber-300">{info.impact}</div>
                <p className="text-slate-200 leading-relaxed">{info.description}</p>
              </div>
            )}
          </div>
          {(criteria.severity === 'ADVERTENCIA' ||
            criteria.observacion?.toLowerCase().startsWith('[advertencia') ||
            criteria.observacion?.toLowerCase().startsWith('[oportunidad de mejora')) && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              {criteria.observacion?.toLowerCase().startsWith('[oportunidad de mejora')
                ? 'Oportunidad de mejora (sin descuento)'
                : 'Advertencia (sin descuento)'}
            </span>
          )}
        </div>

        <div className={`flex ${isMultiOption ? 'flex-col sm:grid sm:grid-cols-2 gap-2' : 'flex-wrap items-center gap-1.5'}`}>
          {options.map((option) => {
            const selected = criteria.status === option;
            const activeClass =
              option === 'Correcto'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : option === 'N/A'
                  ? 'bg-slate-700 text-white border-slate-700'
                  : 'bg-rose-600 text-white border-rose-600';
            const idleClass = 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';

            return (
              <label key={option} className="cursor-pointer">
                <input
                  type="radio"
                  name={radioName}
                  value={option}
                  checked={selected}
                  onChange={() => !readOnly && onStatusChange?.(option)}
                  disabled={readOnly}
                  className="sr-only"
                />
                <div
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors text-left ${
                    selected ? activeClass : idleClass
                  }`}
                >
                  {option}
                </div>
              </label>
            );
          })}
        </div>
      </div>

      {info && <p className="text-xs text-slate-500">{info.description}</p>}

      <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1">
          Observación
        </label>
        <textarea
          placeholder="Observación del auditor sobre este criterio..."
          value={criteria.observacion}
          onChange={(e) => !readOnly && onObsChange?.(e.target.value)}
          disabled={readOnly}
          rows={2}
          className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-slate-50/50 focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-colors resize-y text-slate-700 outline-none"
        />
      </div>
    </div>
  );
}

const safeBinary = (obj: any): AuditCriterion<BinaryStatus> => ({
  status: obj?.status === 'Incorrecto' ? 'Incorrecto' : 'Correcto',
  observacion: obj?.observacion || obj?.observations || '',
  severity: obj?.severity
});

const safeRelated = (obj: any): AuditCriterion<RelatedManagementStatus> => ({
  status:
    obj?.status === 'Incorrecto'
      ? 'Incorrecto'
      : obj?.status === 'N/A'
        ? 'N/A'
        : 'Correcto',
  observacion: obj?.observacion || obj?.observations || '',
  severity: obj?.severity
});

const safeSLA = (obj: any): AuditCriterion<SLAStatus> => {
  const valid = SLA_OPTIONS.find((opt) => opt === obj?.status);
  return {
    status: valid || 'Correcto',
    observacion: obj?.observacion || obj?.observations || '',
    severity: obj?.severity
  };
};

const normalizeAudit = (incoming: any): ChatAudit => {
  const src = incoming || {};
  const errorCritico = {
    resolucion: safeBinary(src.errorCritico?.resolucion),
    registroEnSistemas: safeBinary(src.errorCritico?.registroEnSistemas),
    gestionRelacionada: safeRelated(src.errorCritico?.gestionRelacionada)
  };
  const profesionalismoMaltrato = safeBinary(src.profesionalismo?.maltratoAlCliente);
  const computedTuvoCritico: YesNoStatus =
    src.tuvoCritico === 'Sí' || src.tuvoCritico === 'No'
      ? src.tuvoCritico
      : deriveTuvoCritico({
          errorCritico,
          profesionalismo: { maltratoAlCliente: profesionalismoMaltrato } as any
        });
  const riesgoChurn: ChurnRiskLevel = (CHURN_RISK_OPTIONS as readonly string[]).includes(
    src.riesgoChurn
  )
    ? src.riesgoChurn
    : 'Bajo';
  const clientePerdido =
    typeof src.clientePerdido === 'boolean'
      ? src.clientePerdido
      : riesgoChurn === 'Baja Confirmada';

  return {
    operadorAuditado: src.operadorAuditado || OPERADORES_AUDITADOS[0],
    fechaConversacion: src.fechaConversacion || new Date().toISOString().split('T')[0],
    horaConversacion: src.horaConversacion || '10:00',
    linkConversacion: src.linkConversacion || '',
    canalAuditado: src.canalAuditado || CANALES_AUDITADOS[0],
    motivoAuditoria: src.motivoAuditoria || MOTIVOS_AUDITORIA[0],
    empresaAuditora: src.empresaAuditora || EMPRESAS_AUDITORAS[0],
    auditor: src.auditor || AUDITORES[0],
    dniCliente: src.dniCliente || '',
    tuvoCritico: computedTuvoCritico,
    figuraEnSistemas: src.figuraEnSistemas === 'No' ? 'No' : 'Sí',
    riesgoChurn,
    clientePerdido,
    clientesEnElMes: typeof src.clientesEnElMes === 'number' ? src.clientesEnElMes : undefined,
    clientesPerdidosMes:
      typeof src.clientesPerdidosMes === 'number' ? src.clientesPerdidosMes : undefined,
    churnRatePct: typeof src.churnRatePct === 'number' ? src.churnRatePct : undefined,
    sourceType: src.sourceType,

    errorCritico,
    errorNoCritico: {
      saludoInicial: safeBinary(src.errorNoCritico?.saludoInicial),
      resumen: safeBinary(src.errorNoCritico?.resumen),
      despedida: safeBinary(src.errorNoCritico?.despedida),
      sla: safeSLA(src.errorNoCritico?.sla)
    },
    profesionalismo: {
      predisposicion: safeBinary(src.profesionalismo?.predisposicion),
      manejoDeTransaccion: safeBinary(src.profesionalismo?.manejoDeTransaccion),
      maltratoAlCliente: safeBinary(src.profesionalismo?.maltratoAlCliente),
      cordialidad: safeBinary(src.profesionalismo?.cordialidad),
      ortografia: safeBinary(src.profesionalismo?.ortografia),
      incitaALaBaja: safeBinary(src.profesionalismo?.incitaALaBaja)
    },
    conocimientoProcesos: {
      informacionPlazosFacturacion: safeBinary(src.conocimientoProcesos?.informacionPlazosFacturacion),
      gestionDeRetencion: safeBinary(src.conocimientoProcesos?.gestionDeRetencion),
      gestionDeResolucion: safeBinary(src.conocimientoProcesos?.gestionDeResolucion)
    },
    conocimientoProducto: {
      informacionDeProducto: safeBinary(src.conocimientoProducto?.informacionDeProducto),
      precioDeProducto: safeBinary(src.conocimientoProducto?.precioDeProducto)
    },
    conocimientoSistemas: {
      webcall: safeBinary(src.conocimientoSistemas?.webcall),
      crm: safeBinary(src.conocimientoSistemas?.crm),
      whatsapp: safeRelated(src.conocimientoSistemas?.whatsapp),
      intranet: safeBinary(src.conocimientoSistemas?.intranet)
    },

    overallScore: typeof src.overallScore === 'number' ? src.overallScore : 0,
    transcribedText: src.transcribedText || '',
    coaching: src.coaching
      ? {
          strengths: Array.isArray(src.coaching.strengths) ? src.coaching.strengths : [],
          weaknesses: Array.isArray(src.coaching.weaknesses) ? src.coaching.weaknesses : [],
          actionItems: Array.isArray(src.coaching.actionItems) ? src.coaching.actionItems : [],
          summary: src.coaching.summary || ''
        }
      : undefined,
    sentimentTimeline: src.sentimentTimeline,
    glossaryAnalysis: src.glossaryAnalysis,
    systemCrossCheck: src.systemCrossCheck,
    qaReport: src.qaReport,
    rigidityApplied: src.rigidityApplied,
    llmProviderUsed: src.llmProviderUsed,
    autonomousBatchId: src.autonomousBatchId,
    aiUsage: src.aiUsage
  };
};

const calcSectionRate = (items: Array<{ status: string }>) => {
  const active = items.filter((i) => i.status !== 'N/A');
  if (active.length === 0) return 1;
  const correct = active.filter((i) => isCorrectStatus(i.status)).length;
  return correct / active.length;
};

export const AuditForm: React.FC<AuditFormProps> = ({ audit: propsAudit, onUpdate, readOnly }) => {
  const audit = useMemo(() => normalizeAudit(propsAudit), [propsAudit]);
  const [pdfExported, setPdfExported] = useState(false);

  const sectionScores = useMemo(() => {
    const crit = calcSectionRate([
      audit.errorCritico.resolucion,
      audit.errorCritico.registroEnSistemas,
      audit.errorCritico.gestionRelacionada,
      audit.profesionalismo.maltratoAlCliente
    ]);
    const noCrit = calcSectionRate([
      audit.errorNoCritico.saludoInicial,
      audit.errorNoCritico.resumen,
      audit.errorNoCritico.despedida,
      audit.errorNoCritico.sla
    ]);
    const prof = calcSectionRate([
      audit.profesionalismo.predisposicion,
      audit.profesionalismo.manejoDeTransaccion,
      audit.profesionalismo.cordialidad,
      audit.profesionalismo.ortografia,
      audit.profesionalismo.incitaALaBaja
    ]);
    const proc = calcSectionRate(Object.values(audit.conocimientoProcesos));
    const prod = calcSectionRate(Object.values(audit.conocimientoProducto));
    const sist = calcSectionRate(Object.values(audit.conocimientoSistemas));

    const hasCriticalError =
      [
        audit.errorCritico.resolucion,
        audit.errorCritico.registroEnSistemas,
        audit.errorCritico.gestionRelacionada,
        audit.profesionalismo.maltratoAlCliente
      ].some((c) => c.status === 'Incorrecto') ||
      (audit.rigidityApplied?.matchedCriticalKeywords?.length || 0) > 0;

    // Exact 100-point rubric from official Glosario de Calidad BOT (N/A does not deduct points)
    const earnedPoints =
      (isNonDeductingStatus(audit.errorNoCritico.saludoInicial.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.errorNoCritico.resumen.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.errorNoCritico.despedida.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.errorNoCritico.sla.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.profesionalismo.predisposicion.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.profesionalismo.manejoDeTransaccion.status) ? 2.5 : 0) +
      (isNonDeductingStatus(audit.profesionalismo.cordialidad.status) ? 2.5 : 0) +
      (isNonDeductingStatus(audit.profesionalismo.ortografia.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.profesionalismo.incitaALaBaja.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.conocimientoProcesos.informacionPlazosFacturacion.status) ? 15 : 0) +
      (isNonDeductingStatus(audit.conocimientoProcesos.gestionDeRetencion.status) ? 15 : 0) +
      (isNonDeductingStatus(audit.conocimientoProcesos.gestionDeResolucion.status) ? 15 : 0) +
      (isNonDeductingStatus(audit.conocimientoProducto.informacionDeProducto.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.conocimientoProducto.precioDeProducto.status) ? 5 : 0) +
      (isNonDeductingStatus(audit.conocimientoSistemas.webcall.status) ? 1.25 : 0) +
      (isNonDeductingStatus(audit.conocimientoSistemas.crm.status) ? 1.25 : 0) +
      (isNonDeductingStatus(audit.conocimientoSistemas.whatsapp.status) ? 1.25 : 0) +
      (isNonDeductingStatus(audit.conocimientoSistemas.intranet.status) ? 1.25 : 0);

    return {
      crit,
      noCrit,
      prof,
      proc,
      prod,
      sist,
      hasCriticalError,
      calculatedScore: hasCriticalError ? 0 : earnedPoints / 100
    };
  }, [audit]);

  useEffect(() => {
    if (readOnly || !onUpdate) return;
    if (Math.abs(sectionScores.calculatedScore - audit.overallScore) > 0.005) {
      onUpdate({ ...audit, overallScore: sectionScores.calculatedScore });
    }
  }, [sectionScores.calculatedScore, audit, onUpdate, readOnly]);

  const allCriteria = [
    { name: 'RESOLUCIÓN', section: 'PRECISIÓN ERROR CRÍTICO', item: audit.errorCritico.resolucion },
    { name: 'REGISTRO EN SISTEMAS', section: 'PRECISIÓN ERROR CRÍTICO', item: audit.errorCritico.registroEnSistemas },
    { name: 'GESTIÓN RELACIONADA', section: 'PRECISIÓN ERROR CRÍTICO', item: audit.errorCritico.gestionRelacionada },
    { name: 'SALUDO INICIAL', section: 'PRECISIÓN ERROR NO CRÍTICO', item: audit.errorNoCritico.saludoInicial },
    { name: 'RESUMEN', section: 'PRECISIÓN ERROR NO CRÍTICO', item: audit.errorNoCritico.resumen },
    { name: 'DESPEDIDA', section: 'PRECISIÓN ERROR NO CRÍTICO', item: audit.errorNoCritico.despedida },
    { name: 'SLA', section: 'PRECISIÓN ERROR NO CRÍTICO', item: audit.errorNoCritico.sla },
    { name: 'PREDISPOSICIÓN', section: 'PROFESIONALISMO', item: audit.profesionalismo.predisposicion },
    { name: 'MANEJO DE TRANSACCIÓN', section: 'PROFESIONALISMO', item: audit.profesionalismo.manejoDeTransaccion },
    { name: 'MALTRATO AL CLIENTE', section: 'PROFESIONALISMO', item: audit.profesionalismo.maltratoAlCliente },
    { name: 'CORDIALIDAD', section: 'PROFESIONALISMO', item: audit.profesionalismo.cordialidad },
    { name: 'ORTOGRAFÍA', section: 'PROFESIONALISMO', item: audit.profesionalismo.ortografia },
    { name: 'INCITA A LA BAJA', section: 'PROFESIONALISMO', item: audit.profesionalismo.incitaALaBaja },
    { name: 'INFORMACIÓN DE PLAZOS Y FACTURACIÓN', section: 'CONOCIMIENTO DE PROCESOS', item: audit.conocimientoProcesos.informacionPlazosFacturacion },
    { name: 'GESTIÓN DE RETENCIÓN', section: 'CONOCIMIENTO DE PROCESOS', item: audit.conocimientoProcesos.gestionDeRetencion },
    { name: 'GESTION DE RESOLUCIÓN', section: 'CONOCIMIENTO DE PROCESOS', item: audit.conocimientoProcesos.gestionDeResolucion },
    { name: 'INFORMACIÓN DE PRODUCTO', section: 'CONOCIMIENTO DE PRODUCTO', item: audit.conocimientoProducto.informacionDeProducto },
    { name: 'PRECIO DE PRODUCTO', section: 'CONOCIMIENTO DE PRODUCTO', item: audit.conocimientoProducto.precioDeProducto },
    { name: 'WEBCALL', section: 'CONOCIMIENTO DE SISTEMAS', item: audit.conocimientoSistemas.webcall },
    { name: 'CRM', section: 'CONOCIMIENTO DE SISTEMAS', item: audit.conocimientoSistemas.crm },
    { name: 'WHATSAPP', section: 'CONOCIMIENTO DE SISTEMAS', item: audit.conocimientoSistemas.whatsapp },
    { name: 'INTRANET', section: 'CONOCIMIENTO DE SISTEMAS', item: audit.conocimientoSistemas.intranet }
  ];

  const activeCriteria = allCriteria.filter((c) => c.item.status !== 'N/A');
  const correctCriteria = activeCriteria.filter((c) => isCorrectStatus(c.item.status));
  const incorrectCriteria = activeCriteria.filter((c) => !isCorrectStatus(c.item.status));

  const activeMonthKey = (audit.fechaConversacion || new Date().toISOString().split('T')[0]).slice(0, 7);

  const monthlyChurn = useMemo(() => {
    const stats = computeMonthlyChurnStats(loadStoredAudits(), activeMonthKey);
    const total =
      typeof audit.clientesEnElMes === 'number' && !stats.hasOverride
        ? Math.max(0, audit.clientesEnElMes)
        : stats.clientesEnElMes;
    const lost =
      typeof audit.clientesPerdidosMes === 'number' && !stats.hasOverride
        ? Math.max(0, audit.clientesPerdidosMes)
        : stats.clientesPerdidosMes;
    const rate = total > 0 ? Math.round((lost / total) * 1000) / 10 : 0;
    return {
      clientesEnElMes: total,
      clientesPerdidosMes: lost,
      churnRatePct: rate
    };
  }, [activeMonthKey, audit.clientesEnElMes, audit.clientesPerdidosMes, audit.clientePerdido, audit.riesgoChurn]);

  const updateField = (path: string[], value: any) => {
    if (readOnly || !onUpdate) return;
    const clone = JSON.parse(JSON.stringify(audit));
    let target = clone;
    for (let i = 0; i < path.length - 1; i++) {
      target = target[path[i]];
    }
    target[path[path.length - 1]] = value;

    // Auto-sync tuvoCritico whenever a PEC criterion changes
    if (
      path[0] === 'errorCritico' ||
      (path[0] === 'profesionalismo' && path[1] === 'maltratoAlCliente')
    ) {
      const hasPec =
        clone.errorCritico?.resolucion?.status === 'Incorrecto' ||
        clone.errorCritico?.registroEnSistemas?.status === 'Incorrecto' ||
        clone.errorCritico?.gestionRelacionada?.status === 'Incorrecto' ||
        clone.profesionalismo?.maltratoAlCliente?.status === 'Incorrecto';
      clone.tuvoCritico = hasPec ? 'Sí' : 'No';
      if (!clone.figuraEnSistemas) clone.figuraEnSistemas = 'Sí';
    }

    onUpdate(clone);
  };

  const handleMonthlyChurnEdit = (nextTotal: number, nextLost: number) => {
    if (readOnly || !onUpdate) return;
    const safeTotal = Math.max(0, Math.round(nextTotal));
    const safeLost = Math.max(0, Math.round(nextLost));
    const nextRate = safeTotal > 0 ? Math.round((safeLost / safeTotal) * 1000) / 10 : 0;
    saveMonthlyChurnOverride(activeMonthKey, safeTotal, safeLost);
    onUpdate({
      ...audit,
      clientesEnElMes: safeTotal,
      clientesPerdidosMes: safeLost,
      churnRatePct: nextRate
    });
  };

  const escapeCsvCell = (val: string) => {
    const clean = String(val ?? '').replace(/"/g, '""');
    return `"${clean}"`;
  };

  const exportToCSV = () => {
    const finalScoreFormatted = (audit.overallScore * 100).toFixed(1) + '%';
    const statusText = audit.overallScore >= 0.85 ? 'OBJETIVO CUMPLIDO (>=85%)' : 'NECESITA MEJORA (<85%)';

    const rows: string[][] = [
      ['Sección', 'Campo / Criterio', 'Valor / Estado', 'Observación'],
      ['Cabecera', 'Operador auditado', audit.operadorAuditado, ''],
      ['Cabecera', 'Fecha de la conversación', audit.fechaConversacion, ''],
      ['Cabecera', 'Hora de la conversación', audit.horaConversacion, ''],
      ['Cabecera', 'Link conversación', audit.linkConversacion, ''],
      ['Cabecera', 'Canal Auditado', audit.canalAuditado, ''],
      ['Cabecera', 'Motivo de Auditoría', audit.motivoAuditoria, ''],
      ['Cabecera', 'Empresa Auditora', audit.empresaAuditora, ''],
      ['Cabecera', 'Auditor', audit.auditor, ''],
      ['Cabecera', 'Dni cliente', maskDniForDisplay(audit.dniCliente), ''],
      ['Sistemas / Crítico', '¿Tuvo Error Crítico?', audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No'), 'Se informa aunque sea No'],
      ['Sistemas / Crítico', '¿Figura en Sistemas?', audit.figuraEnSistemas || 'Sí', 'Registrado en CRM / Botmaker'],
      ['Churn / Cartera', 'Riesgo de Churn / Baja', audit.riesgoChurn || 'Bajo', audit.clientePerdido ? 'Cliente perdido en el mes' : 'Cliente retenido / activo'],
      ['Churn / Cartera', 'Clientes en el mes', String(monthlyChurn.clientesEnElMes), `Período ${activeMonthKey}`],
      ['Churn / Cartera', 'Clientes perdidos en el mes', String(monthlyChurn.clientesPerdidosMes), `Período ${activeMonthKey}`],
      ['Churn / Cartera', '% de Churn en la Auditoría', `${monthlyChurn.churnRatePct.toFixed(1)}%`, `${monthlyChurn.clientesPerdidosMes} de ${monthlyChurn.clientesEnElMes} clientes`],
      ['Resumen', 'PUNTAJE FINAL', finalScoreFormatted, statusText],
      ...allCriteria.map((c) => [c.section, c.name, c.item.status, c.item.observacion || ''])
    ];

    if (audit.transcribedText) {
      rows.push(['Conversación', 'Historial de Chat', '', audit.transcribedText]);
    }

    const csvString = '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(
      blob,
      `auditoria_bot_${audit.fechaConversacion || 'hoy'}_${String(audit.horaConversacion || '').replace(/\D/g, '') || 'chat'}.csv`
    );
  };

  const exportToPDF = () => {
    try {
      generateAuditPDF(
        {
          ...audit,
          clientesEnElMes: monthlyChurn.clientesEnElMes,
          clientesPerdidosMes: monthlyChurn.clientesPerdidosMes,
          churnRatePct: monthlyChurn.churnRatePct
        },
        sectionScores,
        allCriteria
      );
      setPdfExported(true);
      setTimeout(() => setPdfExported(false), 3000);
    } catch (err) {
      console.error('Error generando PDF:', err);
    }
  };

  const isKnownOperator = (OPERADORES_AUDITADOS as readonly string[]).includes(audit.operadorAuditado);

  return (
    <div className="max-w-5xl mx-auto bg-white p-6 sm:p-8 rounded-xl border border-slate-200 space-y-10">
      {/* Form Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 text-xs text-slate-500">
            <span>Gestiones BO</span>
            <span aria-hidden="true">·</span>
            <span>Solicitud de baja</span>
            {audit.sourceType && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {audit.sourceType === 'PDF'
                    ? 'PDF transcrito'
                    : audit.sourceType === 'IMAGE'
                      ? 'Captura OCR'
                      : audit.sourceType === 'FILE'
                        ? 'Archivo de chat'
                        : 'Texto de chat'}
                </span>
              </>
            )}
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Auditoría Operador en BOT (Solicitud de baja)
          </h1>
          <p className="text-sm text-slate-500">
            Formulario utilizado para auditorías de las gestiones BO
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-3 shrink-0">
          <div
            className={`px-5 py-3 rounded-xl border text-right ${
              sectionScores.hasCriticalError || audit.overallScore < 0.85
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="text-3xl font-bold font-mono tabular-nums">
              {(audit.overallScore * 100).toFixed(1)}%
            </div>
            <div className="text-xs font-medium mt-0.5">
              {sectionScores.hasCriticalError
                ? 'Reprobado (PEC)'
                : audit.overallScore >= 0.85
                  ? 'Aprobado (≥85%)'
                  : 'Requiere Mejora (<85%)'}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-1 pt-1 border-t border-slate-200/70">
              Crítico: {audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No')} (Sist: {audit.figuraEnSistemas || 'Sí'}) · Churn: {monthlyChurn.churnRatePct.toFixed(1)}%
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportToPDF}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                pdfExported
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-brand-blue hover:bg-blue-700 text-white border-brand-blue'
              }`}
            >
              {pdfExported ? <Check className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              <span>{pdfExported ? 'PDF Descargado' : 'Exportar PDF'}</span>
            </button>
            <button
              type="button"
              onClick={exportToCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium border border-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Exportar CSV
            </button>
          </div>
        </div>
      </div>

      {/* Radar + Coaching Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
        <div className="h-[270px] min-w-0 bg-slate-50/50 rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-600 mb-2 text-center">
            Cumplimiento por Bloque del Formulario
          </div>
          <ResponsiveContainer
            width="100%"
            height={216}
            minWidth={0}
            initialDimension={{ width: 380, height: 216 }}
          >
            <RadarChart
              cx="50%"
              cy="50%"
              outerRadius="75%"
              data={[
                { subject: 'Error Crítico', A: Math.round(sectionScores.crit * 100), fullMark: 100 },
                { subject: 'No Crítico / SLA', A: Math.round(sectionScores.noCrit * 100), fullMark: 100 },
                { subject: 'Profesionalismo', A: Math.round(sectionScores.prof * 100), fullMark: 100 },
                { subject: 'Procesos', A: Math.round(sectionScores.proc * 100), fullMark: 100 },
                { subject: 'Producto', A: Math.round(sectionScores.prod * 100), fullMark: 100 },
                { subject: 'Sistemas', A: Math.round(sectionScores.sist * 100), fullMark: 100 }
              ]}
            >
              <PolarGrid stroke="#CBD5E1" />
              <PolarAngleAxis dataKey="subject" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} />
              <Radar name="Puntaje" dataKey="A" stroke="#1E40AF" fill="#1E40AF" fillOpacity={0.2} />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        {audit.coaching && (
          <div className="space-y-3">
            <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-800 font-semibold text-xs">
                <Award className="w-4 h-4" /> Fortalezas en la Gestión
              </div>
              <ul className="list-disc list-inside text-xs text-emerald-900 space-y-1">
                {audit.coaching.strengths.slice(0, 3).map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-xs">
                <Lightbulb className="w-4 h-4" /> Puntos de Acción
              </div>
              <ul className="list-disc list-inside text-xs text-amber-950 space-y-1">
                {audit.coaching.actionItems.slice(0, 3).map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 0: DATOS DEL FORMULARIO (9 CAMPOS OFICIALES) */}
      <section className="space-y-5 bg-slate-50/70 p-6 rounded-xl border border-slate-200">
        <SectionHeader
          title="Datos de la Conversación y Auditoría"
          subtitle="Campos obligatorios del formulario"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* 1. Operador auditado */}
          <div className="lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Operador auditado <span className="text-rose-600">*</span>
            </label>
            <select
              value={isKnownOperator ? audit.operadorAuditado : '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  updateField(['operadorAuditado'], e.target.value);
                }
              }}
              disabled={readOnly}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            >
              {OPERADORES_AUDITADOS.map((op) => (
                <option key={op} value={op}>{op}</option>
              ))}
              {!isKnownOperator && (
                <option value="__custom__">{audit.operadorAuditado}</option>
              )}
            </select>
          </div>

          {/* 9. Dni cliente */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Dni cliente <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={audit.dniCliente}
              onChange={(e) => updateField(['dniCliente'], e.target.value)}
              disabled={readOnly}
              placeholder="Ej: 35442190"
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-medium text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          {/* 2. Fecha de la conversación */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Fecha de la conversación <span className="text-rose-600">*</span>
            </label>
            <input
              type="date"
              value={audit.fechaConversacion}
              onChange={(e) => updateField(['fechaConversacion'], e.target.value)}
              disabled={readOnly}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-medium text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          {/* 3. Hora de la conversación */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Hora de la conversación <span className="text-rose-600">*</span>
            </label>
            <input
              type="time"
              value={audit.horaConversacion}
              onChange={(e) => updateField(['horaConversacion'], e.target.value)}
              disabled={readOnly}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-medium text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          {/* 6. Motivo de Auditoría */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Motivo de Auditoría <span className="text-rose-600">*</span>
            </label>
            <select
              value={audit.motivoAuditoria}
              onChange={(e) => updateField(['motivoAuditoria'], e.target.value)}
              disabled={readOnly}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            >
              {MOTIVOS_AUDITORIA.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {/* 4. Link conversación */}
          <div className="md:col-span-2 lg:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Link conversación <span className="text-rose-600">*</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={audit.linkConversacion}
                onChange={(e) => updateField(['linkConversacion'], e.target.value)}
                disabled={readOnly}
                placeholder="https://crm.ejemplo.com/chats/..."
                className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
              />
              {audit.linkConversacion && /^https?:\/\//i.test(audit.linkConversacion) && (
                <a
                  href={audit.linkConversacion}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:text-brand-blue flex items-center gap-1.5 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Abrir
                </a>
              )}
            </div>
          </div>
        </div>

        {/* 5. Canal Auditado (7 opciones) */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">
            Canal Auditado <span className="text-rose-600">*</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {CANALES_AUDITADOS.map((canal) => (
              <label key={canal} className="cursor-pointer">
                <input
                  type="radio"
                  name="form-canal-auditado"
                  value={canal}
                  checked={audit.canalAuditado === canal}
                  onChange={() => !readOnly && updateField(['canalAuditado'], canal)}
                  disabled={readOnly}
                  className="sr-only"
                />
                <div
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    audit.canalAuditado === canal
                      ? 'bg-brand-blue text-white border-brand-blue'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {canal}
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* 7. Empresa Auditora & 8. Auditor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-2">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Empresa Auditora <span className="text-rose-600">*</span>
            </label>
            <div className="flex gap-2">
              {EMPRESAS_AUDITORAS.map((emp) => (
                <label key={emp} className="flex-1 cursor-pointer">
                  <input
                    type="radio"
                    name="form-empresa-auditora"
                    value={emp}
                    checked={audit.empresaAuditora === emp}
                    onChange={() => !readOnly && updateField(['empresaAuditora'], emp)}
                    disabled={readOnly}
                    className="sr-only"
                  />
                  <div
                    className={`px-3 py-2 rounded-lg text-xs font-medium border text-center transition-colors ${
                      audit.empresaAuditora === emp
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {emp}
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Auditor <span className="text-rose-600">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {AUDITORES.map((aud) => (
                <label key={aud} className="cursor-pointer">
                  <input
                    type="radio"
                    name="form-auditor"
                    value={aud}
                    checked={audit.auditor === aud}
                    onChange={() => !readOnly && updateField(['auditor'], aud)}
                    disabled={readOnly}
                    className="sr-only"
                  />
                  <div
                    className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors truncate ${
                      audit.auditor === aud
                        ? 'bg-brand-blue text-white border-brand-blue'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                    title={aud}
                  >
                    {aud}
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Control Crítico en Sistemas, Riesgo de Churn y Cartera del Mes */}
        <div className="pt-4 border-t border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                Control Crítico en Sistemas, Riesgo Churn y Cartera Mensual
              </h4>
              <p className="text-[11px] text-slate-500">
                El estado de error crítico (Sí / No) figura en sistemas aunque no haya desvío PEC.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums font-bold text-slate-900 bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
              % Churn en la Auditoría: {monthlyChurn.churnRatePct.toFixed(1)}%
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* ¿Tuvo Error Crítico? */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                ¿Tuvo Error Crítico? <span className="text-rose-600">*</span>
              </label>
              <div className="flex gap-2">
                {YES_NO_OPTIONS.map((opt) => {
                  const selected = (audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No')) === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={readOnly}
                      onClick={() => updateField(['tuvoCritico'], opt)}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        selected
                          ? opt === 'Sí'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ¿Figura en Sistemas? */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                ¿Figura en Sistemas? <span className="text-rose-600">*</span>
              </label>
              <div className="flex gap-2">
                {YES_NO_OPTIONS.map((opt) => {
                  const selected = (audit.figuraEnSistemas || 'Sí') === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={readOnly}
                      onClick={() => updateField(['figuraEnSistemas'], opt)}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        selected
                          ? opt === 'Sí'
                            ? 'bg-brand-blue text-white border-brand-blue'
                            : 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Riesgo de Churn / Riesgo de Baja */}
            <div className="lg:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Riesgo de Churn / Riesgo de Baja <span className="text-rose-600">*</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CHURN_RISK_OPTIONS.map((risk) => {
                  const selected = (audit.riesgoChurn || 'Bajo') === risk;
                  const activeCls =
                    risk === 'Bajo'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : risk === 'Medio'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : risk === 'Alto'
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-rose-600 text-white border-rose-600';
                  return (
                    <button
                      key={risk}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        if (readOnly || !onUpdate) return;
                        onUpdate({
                          ...audit,
                          riesgoChurn: risk,
                          clientePerdido: risk === 'Baja Confirmada' ? true : audit.clientePerdido && risk === 'Alto' ? true : false
                        });
                      }}
                      className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        selected
                          ? activeCls
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {risk}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            {/* Resultado en el mes: Retenido vs Perdido */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Resultado del Cliente
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    if (readOnly || !onUpdate) return;
                    onUpdate({
                      ...audit,
                      clientePerdido: false,
                      riesgoChurn: audit.riesgoChurn === 'Baja Confirmada' ? 'Alto' : audit.riesgoChurn
                    });
                  }}
                  className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    !audit.clientePerdido
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Retenido
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    if (readOnly || !onUpdate) return;
                    onUpdate({
                      ...audit,
                      clientePerdido: true,
                      riesgoChurn: 'Baja Confirmada'
                    });
                  }}
                  className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    audit.clientePerdido
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Perdido (Baja)
                </button>
              </div>
            </div>

            {/* Clientes en el mes */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Clientes en el mes ({activeMonthKey})
              </label>
              <input
                type="number"
                min={0}
                disabled={readOnly}
                value={monthlyChurn.clientesEnElMes}
                onChange={(e) =>
                  handleMonthlyChurnEdit(Number(e.target.value), monthlyChurn.clientesPerdidosMes)
                }
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
              />
            </div>

            {/* Clientes perdidos en el mes */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Clientes perdidos en el mes
              </label>
              <input
                type="number"
                min={0}
                disabled={readOnly}
                value={monthlyChurn.clientesPerdidosMes}
                onChange={(e) =>
                  handleMonthlyChurnEdit(monthlyChurn.clientesEnElMes, Number(e.target.value))
                }
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold text-rose-700 outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
              />
            </div>

            {/* % de Churn en la Auditoría */}
            <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2">
              <div className="text-[11px] font-medium text-slate-500">% Churn en Auditoría</div>
              <div
                className={`text-base font-bold font-mono tabular-nums ${
                  monthlyChurn.churnRatePct >= 20
                    ? 'text-rose-700'
                    : monthlyChurn.churnRatePct >= 10
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {monthlyChurn.churnRatePct.toFixed(1)}%{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  ({monthlyChurn.clientesPerdidosMes}/{monthlyChurn.clientesEnElMes})
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* BLOQUE 1: PRECISIÓN ERROR CRÍTICO */}
      <section className="space-y-4">
        <SectionHeader
          title="PRECISIÓN ERROR CRÍTICO"
          subtitle={`Sin flexibilidad (PEC 0%) · Cumplimiento: ${Math.round(sectionScores.crit * 100)}%`}
        />
        <div className="space-y-4">
          <CriteriaRow
            label="RESOLUCIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.errorCritico.resolucion}
            onStatusChange={(s) => updateField(['errorCritico', 'resolucion', 'status'], s)}
            onObsChange={(o) => updateField(['errorCritico', 'resolucion', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="REGISTRO EN SISTEMAS"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.errorCritico.registroEnSistemas}
            onStatusChange={(s) => updateField(['errorCritico', 'registroEnSistemas', 'status'], s)}
            onObsChange={(o) => updateField(['errorCritico', 'registroEnSistemas', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="GESTIÓN RELACIONADA"
            options={['Correcto', 'Incorrecto', 'N/A'] as const}
            criteria={audit.errorCritico.gestionRelacionada}
            onStatusChange={(s) => updateField(['errorCritico', 'gestionRelacionada', 'status'], s)}
            onObsChange={(o) => updateField(['errorCritico', 'gestionRelacionada', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* BLOQUE 2: PRECISIÓN ERROR NO CRÍTICO */}
      <section className="space-y-4">
        <SectionHeader
          title="PRECISIÓN ERROR NO CRÍTICO"
          subtitle={`Calidad (Criterio flexible) · Cumplimiento: ${Math.round(sectionScores.noCrit * 100)}%`}
        />
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <CriteriaRow
              label="SALUDO INICIAL"
              options={['Correcto', 'Incorrecto'] as const}
              criteria={audit.errorNoCritico.saludoInicial}
              onStatusChange={(s) => updateField(['errorNoCritico', 'saludoInicial', 'status'], s)}
              onObsChange={(o) => updateField(['errorNoCritico', 'saludoInicial', 'observacion'], o)}
              readOnly={readOnly}
            />
            <CriteriaRow
              label="RESUMEN"
              options={['Correcto', 'Incorrecto'] as const}
              criteria={audit.errorNoCritico.resumen}
              onStatusChange={(s) => updateField(['errorNoCritico', 'resumen', 'status'], s)}
              onObsChange={(o) => updateField(['errorNoCritico', 'resumen', 'observacion'], o)}
              readOnly={readOnly}
            />
            <CriteriaRow
              label="DESPEDIDA"
              options={['Correcto', 'Incorrecto'] as const}
              criteria={audit.errorNoCritico.despedida}
              onStatusChange={(s) => updateField(['errorNoCritico', 'despedida', 'status'], s)}
              onObsChange={(o) => updateField(['errorNoCritico', 'despedida', 'observacion'], o)}
              readOnly={readOnly}
            />
          </div>
          <CriteriaRow
            label="SLA"
            options={SLA_OPTIONS}
            criteria={audit.errorNoCritico.sla}
            onStatusChange={(s) => updateField(['errorNoCritico', 'sla', 'status'], s)}
            onObsChange={(o) => updateField(['errorNoCritico', 'sla', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* BLOQUE 3: PROFESIONALISMO */}
      <section className="space-y-4">
        <SectionHeader
          title="PROFESIONALISMO"
          subtitle={`Calidad flexible (excepto Maltrato PEC) · Cumplimiento: ${Math.round(sectionScores.prof * 100)}%`}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CriteriaRow
            label="PREDISPOSICIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.predisposicion}
            onStatusChange={(s) => updateField(['profesionalismo', 'predisposicion', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'predisposicion', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="MANEJO DE TRANSACCIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.manejoDeTransaccion}
            onStatusChange={(s) => updateField(['profesionalismo', 'manejoDeTransaccion', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'manejoDeTransaccion', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="MALTRATO AL CLIENTE"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.maltratoAlCliente}
            onStatusChange={(s) => updateField(['profesionalismo', 'maltratoAlCliente', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'maltratoAlCliente', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="CORDIALIDAD"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.cordialidad}
            onStatusChange={(s) => updateField(['profesionalismo', 'cordialidad', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'cordialidad', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="ORTOGRAFÍA"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.ortografia}
            onStatusChange={(s) => updateField(['profesionalismo', 'ortografia', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'ortografia', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="INCITA A LA BAJA"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.profesionalismo.incitaALaBaja}
            onStatusChange={(s) => updateField(['profesionalismo', 'incitaALaBaja', 'status'], s)}
            onObsChange={(o) => updateField(['profesionalismo', 'incitaALaBaja', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* BLOQUE 4: CONOCIMIENTO DE PROCESOS */}
      <section className="space-y-4">
        <SectionHeader
          title="CONOCIMIENTO DE PROCESOS"
          subtitle={`Calidad (Criterio flexible) · Cumplimiento: ${Math.round(sectionScores.proc * 100)}%`}
        />
        <div className="space-y-4">
          <CriteriaRow
            label="INFORMACIÓN DE PLAZOS Y FACTURACIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoProcesos.informacionPlazosFacturacion}
            onStatusChange={(s) => updateField(['conocimientoProcesos', 'informacionPlazosFacturacion', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoProcesos', 'informacionPlazosFacturacion', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="GESTIÓN DE RETENCIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoProcesos.gestionDeRetencion}
            onStatusChange={(s) => updateField(['conocimientoProcesos', 'gestionDeRetencion', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoProcesos', 'gestionDeRetencion', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="GESTION DE RESOLUCIÓN"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoProcesos.gestionDeResolucion}
            onStatusChange={(s) => updateField(['conocimientoProcesos', 'gestionDeResolucion', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoProcesos', 'gestionDeResolucion', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* BLOQUE 5: CONOCIMIENTO DE PRODUCTO */}
      <section className="space-y-4">
        <SectionHeader
          title="CONOCIMIENTO DE PRODUCTO"
          subtitle={`Calidad (Criterio flexible) · Cumplimiento: ${Math.round(sectionScores.prod * 100)}%`}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CriteriaRow
            label="INFORMACIÓN DE PRODUCTO"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoProducto.informacionDeProducto}
            onStatusChange={(s) => updateField(['conocimientoProducto', 'informacionDeProducto', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoProducto', 'informacionDeProducto', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="PRECIO DE PRODUCTO"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoProducto.precioDeProducto}
            onStatusChange={(s) => updateField(['conocimientoProducto', 'precioDeProducto', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoProducto', 'precioDeProducto', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* BLOQUE 6: CONOCIMIENTO DE SISTEMAS */}
      <section className="space-y-4">
        <SectionHeader
          title="CONOCIMIENTO DE SISTEMAS"
          subtitle={`Calidad (Criterio flexible) · Cumplimiento: ${Math.round(sectionScores.sist * 100)}%`}
        />
        <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-slate-700">Registro Crítico en Sistemas:</span>
            <span
              className={`font-mono font-bold ${
                (audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No')) === 'Sí'
                  ? 'text-rose-700'
                  : 'text-emerald-700'
              }`}
            >
              Tuvo Crítico: {audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No')}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-mono font-semibold text-brand-blue">
              Figura en Sistemas: {audit.figuraEnSistemas || 'Sí'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Informado en CRM / Botmaker incluso cuando no tuvo error crítico
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CriteriaRow
            label="WEBCALL"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoSistemas.webcall}
            onStatusChange={(s) => updateField(['conocimientoSistemas', 'webcall', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoSistemas', 'webcall', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="CRM"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoSistemas.crm}
            onStatusChange={(s) => updateField(['conocimientoSistemas', 'crm', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoSistemas', 'crm', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="WHATSAPP"
            options={['Correcto', 'Incorrecto', 'N/A'] as const}
            criteria={audit.conocimientoSistemas.whatsapp as any}
            onStatusChange={(s) => updateField(['conocimientoSistemas', 'whatsapp', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoSistemas', 'whatsapp', 'observacion'], o)}
            readOnly={readOnly}
          />
          <CriteriaRow
            label="INTRANET"
            options={['Correcto', 'Incorrecto'] as const}
            criteria={audit.conocimientoSistemas.intranet}
            onStatusChange={(s) => updateField(['conocimientoSistemas', 'intranet', 'status'], s)}
            onObsChange={(o) => updateField(['conocimientoSistemas', 'intranet', 'observacion'], o)}
            readOnly={readOnly}
          />
        </div>
      </section>

      {/* RESUMEN DE CIERRE */}
      <section className="pt-6 border-t border-slate-200">
        <div className="bg-slate-900 text-white p-6 rounded-xl space-y-5">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-5 border-b border-slate-800">
            <div>
              <h2 className="text-xl font-bold text-white">Puntaje Final del Monitoreo BO</h2>
              <p className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                {correctCriteria.length} de {activeCriteria.length} criterios correctos · {incorrectCriteria.length} con desvío · Crítico: {audit.tuvoCritico || (sectionScores.hasCriticalError ? 'Sí' : 'No')} (Sist: {audit.figuraEnSistemas || 'Sí'}) · Churn: {monthlyChurn.churnRatePct.toFixed(1)}%
              </p>
            </div>
            <div className="text-left md:text-right">
              <div className={`text-3xl font-bold font-mono tabular-nums ${
                sectionScores.hasCriticalError || audit.overallScore < 0.85 ? 'text-rose-400' : 'text-emerald-400'
              }`}>
                {(audit.overallScore * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-300">
                {sectionScores.hasCriticalError
                  ? 'Reprobado (PEC · Error Crítico)'
                  : audit.overallScore >= 0.85
                    ? 'Aprobado (≥85%)'
                    : 'Necesita Mejora (<85%)'}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <span className="text-xs text-slate-300">
              Exporta el formulario completo con observaciones para registro de calidad:
            </span>
            <div className="flex gap-2.5 shrink-0">
              <button
                type="button"
                onClick={exportToPDF}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pdfExported
                    ? 'bg-emerald-600 text-white'
                    : 'bg-brand-blue hover:bg-blue-700 text-white'
                }`}
              >
                {pdfExported ? <Check className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                <span>{pdfExported ? 'PDF Descargado' : 'Exportar PDF'}</span>
              </button>
              <button
                type="button"
                onClick={exportToCSV}
                className="flex items-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" /> Exportar CSV
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Coaching Suggestions */}
      <CoachingSuggestionsPanel
        audit={audit}
        incorrectCriteria={incorrectCriteria}
        correctCriteria={correctCriteria}
      />
    </div>
  );
};

const CoachingSuggestionsPanel: React.FC<{
  audit: ChatAudit;
  incorrectCriteria: Array<{ name: string; section: string; item: { status: string; observacion: string } }>;
  correctCriteria: Array<{ name: string; section: string; item: { status: string; observacion: string } }>;
}> = ({ audit, incorrectCriteria, correctCriteria }) => {
  const [copied, setCopied] = useState(false);
  const [isEditingMessage, setIsEditingMessage] = useState(false);

  const scorePct = (audit.overallScore * 100).toFixed(1);

  const defaultCoachingMessage = useMemo(() => {
    let msg = `Hola ${audit.operadorAuditado},\n\n`;
    msg += `Comparto el feedback de calidad del chat auditado (${audit.canalAuditado} · ${audit.fechaConversacion} ${audit.horaConversacion} · DNI ${maskDniForDisplay(audit.dniCliente) || 'N/A'}).\n\n`;
    msg += `Puntaje obtenido: ${scorePct}% (Objetivo: 85.0%)\n`;
    msg += `Motivo: ${audit.motivoAuditoria} · Auditor: ${audit.auditor}\n\n`;

    if (incorrectCriteria.length > 0) {
      msg += `Puntos a mejorar (${incorrectCriteria.length}):\n`;
      incorrectCriteria.forEach((c, idx) => {
        msg += `${idx + 1}. [${c.section}] ${c.name} -> ${c.item.status}\n`;
        if (c.item.observacion) {
          msg += `   Observación: ${c.item.observacion}\n`;
        }
      });
      msg += `\n`;
    } else {
      msg += `Excelente gestión: no se detectaron desvíos en los criterios evaluados.\n\n`;
    }

    if (correctCriteria.length > 0) {
      msg += `Fortalezas destacadas: ${correctCriteria.slice(0, 4).map((c) => c.name).join(', ')}.\n\n`;
    }

    if (audit.coaching?.actionItems && audit.coaching.actionItems.length > 0) {
      msg += `Plan de acción:\n`;
      audit.coaching.actionItems.forEach((item) => {
        msg += `- ${item}\n`;
      });
    }

    return msg;
  }, [audit, incorrectCriteria, correctCriteria, scorePct]);

  const [message, setMessage] = useState(defaultCoachingMessage);

  useEffect(() => {
    setMessage(defaultCoachingMessage);
  }, [defaultCoachingMessage]);

  const handleCopy = () => {
    navigator.clipboard.writeText(message);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <section className="pt-6 border-t border-slate-200 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Retroalimentación y Coaching</h2>
          <p className="text-xs text-slate-500">
            Resumen listo para compartir con {audit.operadorAuditado}.
          </p>
        </div>
        <div className="text-xs font-medium flex items-center gap-1.5">
          {incorrectCriteria.length > 0 ? (
            <span className="text-amber-700 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> {incorrectCriteria.length} criterio(s) a reforzar
            </span>
          ) : (
            <span className="text-emerald-700 flex items-center gap-1.5">
              <Check className="w-4 h-4" /> Sin desvíos
            </span>
          )}
        </div>
      </div>

      {incorrectCriteria.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {incorrectCriteria.map((c, idx) => (
            <div key={idx} className="p-4 bg-rose-50/40 border border-rose-200 rounded-xl space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900">{c.name}</div>
                  <div className="text-[11px] text-slate-500">{c.section}</div>
                </div>
                <span className="text-xs font-semibold text-rose-700 shrink-0">{c.item.status}</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {c.item.observacion || 'Sin observación adicional registrada.'}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/50 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2 text-slate-800">
            <MessageSquare className="w-4 h-4 text-brand-blue" />
            <h3 className="text-xs font-bold uppercase tracking-wide">Mensaje de Feedback</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsEditingMessage(!isEditingMessage)}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isEditingMessage ? 'Vista Previa' : 'Editar'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                copied ? 'bg-emerald-600 text-white' : 'bg-brand-blue hover:bg-blue-700 text-white'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar Feedback'}</span>
            </button>
          </div>
        </div>

        {isEditingMessage ? (
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={10}
            className="w-full p-3.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue outline-none text-slate-800"
          />
        ) : (
          <div className="bg-white p-4 rounded-lg border border-slate-200 text-xs text-slate-800 whitespace-pre-line leading-relaxed max-h-72 overflow-y-auto">
            {message}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
            Listo para enviar en 1-a-1 o chat interno.
          </span>
          {audit.coaching?.summary && (
            <span className="hidden md:inline-flex items-center gap-1 text-slate-400">
              <ListChecks className="w-3.5 h-3.5" /> Resumen ejecutivo incluido
            </span>
          )}
        </div>
      </div>
    </section>
  );
};
