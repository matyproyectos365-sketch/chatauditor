import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileDown,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingDown,
  ClipboardList,
  ExternalLink
} from 'lucide-react';
import { ChatAudit } from '../types';
import {
  StoredAuditSummary,
  loadStoredAudits,
  resetStoredAudits
} from '../utils/auditStorage';
import { exportChatAuditPDF } from '../utils/pdfExport';
import { downloadBlob } from '../utils/fileDownload';
import { maskDniForDisplay } from '../utils/piiMask';

interface CriticalErrorsSummaryProps {
  onOpenAudit?: (audit: ChatAudit) => void;
  refreshTrigger?: number;
  /** Trae la auditoría completa (con el chat) si la lista vino sin el texto. */
  loadFullAudit?: (audit: ChatAudit) => Promise<ChatAudit>;
}

type CriticalCriterionFilter = 'ALL' | 'resolucion' | 'registroEnSistemas' | 'gestionRelacionada';

const CRITERION_LABELS: Record<Exclude<CriticalCriterionFilter, 'ALL'>, string> = {
  resolucion: 'Resolución',
  registroEnSistemas: 'Registro en Sistemas',
  gestionRelacionada: 'Gestión Relacionada'
};

export const CriticalErrorsSummary: React.FC<CriticalErrorsSummaryProps> = ({
  onOpenAudit,
  refreshTrigger = 0,
  loadFullAudit
}) => {
  const [audits, setAudits] = useState<StoredAuditSummary[]>(() => loadStoredAudits());
  const [criterionFilter, setCriterionFilter] = useState<CriticalCriterionFilter>('ALL');
  const [operatorFilter, setOperatorFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyWithErrors, setOnlyWithErrors] = useState<boolean>(true);

  React.useEffect(() => {
    setAudits(loadStoredAudits());
  }, [refreshTrigger]);

  const operatorsList = useMemo(() => {
    const s = new Set<string>();
    audits.forEach((a) => {
      if (a.operadorAuditado) s.add(a.operadorAuditado);
    });
    return Array.from(s).sort();
  }, [audits]);

  const channelsList = useMemo(() => {
    const s = new Set<string>();
    audits.forEach((a) => {
      if (a.canalAuditado) s.add(a.canalAuditado);
    });
    return Array.from(s).sort();
  }, [audits]);

  // Global metrics across all stored audits
  const metrics = useMemo(() => {
    const totalChats = audits.length;
    let chatsWithCriticalError = 0;
    let resolucionFails = 0;
    let registroFails = 0;
    let gestionFails = 0;
    let resolucionActive = 0;
    let registroActive = 0;
    let gestionActive = 0;

    const operatorStats = new Map<
      string,
      {
        operador: string;
        totalChats: number;
        totalCriticalFails: number;
        resolucion: number;
        registro: number;
        gestion: number;
      }
    >();

    audits.forEach((a) => {
      const resFail = a.errorCritico.resolucion?.status === 'Incorrecto';
      const regFail = a.errorCritico.registroEnSistemas?.status === 'Incorrecto';
      const gesFail = a.errorCritico.gestionRelacionada?.status === 'Incorrecto';

      if (a.errorCritico.resolucion?.status !== 'N/A') resolucionActive++;
      if (a.errorCritico.registroEnSistemas?.status !== 'N/A') registroActive++;
      if (a.errorCritico.gestionRelacionada?.status !== 'N/A') gestionActive++;

      if (resFail) resolucionFails++;
      if (regFail) registroFails++;
      if (gesFail) gestionFails++;

      const failCount = (resFail ? 1 : 0) + (regFail ? 1 : 0) + (gesFail ? 1 : 0);
      if (failCount > 0) chatsWithCriticalError++;

      const existing = operatorStats.get(a.operadorAuditado) || {
        operador: a.operadorAuditado,
        totalChats: 0,
        totalCriticalFails: 0,
        resolucion: 0,
        registro: 0,
        gestion: 0
      };
      existing.totalChats += 1;
      existing.totalCriticalFails += failCount;
      if (resFail) existing.resolucion += 1;
      if (regFail) existing.registro += 1;
      if (gesFail) existing.gestion += 1;
      operatorStats.set(a.operadorAuditado, existing);
    });

    const totalCriticalFindings = resolucionFails + registroFails + gestionFails;
    const criticalChatRate = totalChats > 0 ? Math.round((chatsWithCriticalError / totalChats) * 100) : 0;

    const criterionBreakdown = [
      {
        key: 'resolucion' as const,
        name: 'Resolución',
        errores: resolucionFails,
        cumplimiento:
          resolucionActive > 0
            ? Math.round(((resolucionActive - resolucionFails) / resolucionActive) * 100)
            : 100,
        color: '#DC2626'
      },
      {
        key: 'registroEnSistemas' as const,
        name: 'Registro en Sistemas',
        errores: registroFails,
        cumplimiento:
          registroActive > 0
            ? Math.round(((registroActive - registroFails) / registroActive) * 100)
            : 100,
        color: '#D97706'
      },
      {
        key: 'gestionRelacionada' as const,
        name: 'Gestión Relacionada',
        errores: gestionFails,
        cumplimiento:
          gestionActive > 0
            ? Math.round(((gestionActive - gestionFails) / gestionActive) * 100)
            : 100,
        color: '#1E40AF'
      }
    ];

    const topCriterion = [...criterionBreakdown].sort((a, b) => b.errores - a.errores)[0];
    const operatorRanking = Array.from(operatorStats.values())
      .filter((op) => op.totalCriticalFails > 0)
      .sort((a, b) => b.totalCriticalFails - a.totalCriticalFails);

    return {
      totalChats,
      chatsWithCriticalError,
      criticalChatRate,
      totalCriticalFindings,
      criterionBreakdown,
      topCriterion,
      operatorRanking
    };
  }, [audits]);

  const filteredAudits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return audits.filter((a) => {
      const resFail = a.errorCritico.resolucion?.status === 'Incorrecto';
      const regFail = a.errorCritico.registroEnSistemas?.status === 'Incorrecto';
      const gesFail = a.errorCritico.gestionRelacionada?.status === 'Incorrecto';
      const hasAnyFail = resFail || regFail || gesFail;

      if (onlyWithErrors && !hasAnyFail) return false;

      if (criterionFilter === 'resolucion' && !resFail) return false;
      if (criterionFilter === 'registroEnSistemas' && !regFail) return false;
      if (criterionFilter === 'gestionRelacionada' && !gesFail) return false;

      if (operatorFilter !== 'ALL' && a.operadorAuditado !== operatorFilter) return false;
      if (channelFilter !== 'ALL' && a.canalAuditado !== channelFilter) return false;

      if (q) {
        const haystack = [
          a.operadorAuditado,
          a.dniCliente,
          a.canalAuditado,
          a.errorCritico.resolucion?.observacion,
          a.errorCritico.registroEnSistemas?.observacion,
          a.errorCritico.gestionRelacionada?.observacion
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [audits, criterionFilter, operatorFilter, channelFilter, searchQuery, onlyWithErrors]);

  const exportCriticalErrorsCSV = () => {
    const escapeCell = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows: string[][] = [
      [
        'Fecha',
        'Hora',
        'Operador',
        'Canal',
        'DNI Cliente',
        'Puntaje Global',
        '¿Tuvo Crítico?',
        '¿Figura en Sistemas?',
        'Riesgo Churn',
        'Cliente Perdido',
        'Resolución (Estado)',
        'Resolución (Observación IA)',
        'Registro en Sistemas (Estado)',
        'Registro en Sistemas (Observación IA)',
        'Gestión Relacionada (Estado)',
        'Gestión Relacionada (Observación IA)'
      ],
      ...filteredAudits.map((a) => {
        const hasFail =
          a.errorCritico.resolucion.status === 'Incorrecto' ||
          a.errorCritico.registroEnSistemas.status === 'Incorrecto' ||
          a.errorCritico.gestionRelacionada.status === 'Incorrecto';
        const tuvoCrit = a.tuvoCritico || (hasFail ? 'Sí' : 'No');
        const figSist = a.figuraEnSistemas || 'Sí';
        return [
          a.fechaConversacion,
          a.horaConversacion,
          a.operadorAuditado,
          a.canalAuditado,
          maskDniForDisplay(a.dniCliente),
          `${(a.overallScore * 100).toFixed(1)}%`,
          tuvoCrit,
          figSist,
          a.riesgoChurn || 'Bajo',
          a.clientePerdido ? 'Sí' : 'No',
          a.errorCritico.resolucion.status,
          a.errorCritico.resolucion.observacion || '',
          a.errorCritico.registroEnSistemas.status,
          a.errorCritico.registroEnSistemas.observacion || '',
          a.errorCritico.gestionRelacionada.status,
          a.errorCritico.gestionRelacionada.observacion || ''
        ];
      })
    ];

    const csv = '\uFEFF' + rows.map((r) => r.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `resumen_errores_criticos_${new Date().toISOString().split('T')[0]}.csv`);
  };

  const handleReset = () => {
    setAudits(resetStoredAudits());
    setCriterionFilter('ALL');
    setOperatorFilter('ALL');
    setChannelFilter('ALL');
    setSearchQuery('');
  };

  const CustomBarTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload;
      return (
        <div className="bg-slate-900 text-white p-3 rounded-lg border border-slate-700 text-xs space-y-1">
          <div className="font-semibold">{item.name}</div>
          <div className="font-mono tabular-nums text-rose-400">
            Errores detectados: {item.errores}
          </div>
          <div className="font-mono tabular-nums text-emerald-400">
            Cumplimiento: {item.cumplimiento}%
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Resumen de Errores Críticos (IA)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Consolidado de fallas en Resolución, Registro en Sistemas y Gestión Relacionada a través de los chats auditados.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={exportCriticalErrorsCSV}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="p-2 text-slate-500 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            title="Restablecer datos de demostración"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <ClipboardList className="w-3.5 h-3.5 text-slate-400" />
            Chats Auditados
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.totalChats}
          </div>
          <div className="text-xs text-slate-500">Base analizada</div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
            Crítico en Sistemas (Sí / No)
          </div>
          <div className="text-2xl font-bold text-rose-700 font-mono tabular-nums">
            {metrics.chatsWithCriticalError}{' '}
            <span className="text-sm font-normal text-slate-500">
              Sí ({metrics.criticalChatRate}%)
            </span>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {metrics.totalChats - metrics.chatsWithCriticalError} sin crítico (No) en sistemas
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Total Hallazgos Críticos
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.totalCriticalFindings}
          </div>
          <div className="text-xs text-slate-500">Suma de los 3 criterios</div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-brand-blue" />
            Área Prioritaria de Mejora
          </div>
          <div className="text-base font-bold text-slate-900 truncate pt-1">
            {metrics.topCriterion && metrics.topCriterion.errores > 0
              ? metrics.topCriterion.name
              : 'Sin desvíos'}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {metrics.topCriterion && metrics.topCriterion.errores > 0
              ? `${metrics.topCriterion.errores} fallas · ${metrics.topCriterion.cumplimiento}% OK`
              : '100% cumplimiento'}
          </div>
        </div>
      </div>

      {/* Distribution Chart + Operator Ranking */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Incidencia por Criterio Crítico
              </h2>
              <p className="text-xs text-slate-500">
                Cantidad de chats marcados como Incorrecto por la IA
              </p>
            </div>
          </div>

          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer
              width="100%"
              height={224}
              minWidth={0}
              initialDimension={{ width: 520, height: 224 }}
            >
              <BarChart
                data={metrics.criterionBreakdown}
                margin={{ top: 10, right: 16, left: -16, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <Tooltip content={<CustomBarTooltip />} />
                <Bar dataKey="errores" radius={[6, 6, 0, 0]} maxBarSize={56}>
                  {metrics.criterionBreakdown.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            {metrics.criterionBreakdown.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  setCriterionFilter(criterionFilter === item.key ? 'ALL' : item.key)
                }
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  criterionFilter === item.key
                    ? 'border-brand-blue bg-blue-50/50'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/70'
                }`}
              >
                <div className="text-xs font-semibold text-slate-800 truncate">{item.name}</div>
                <div className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                  {item.errores} error{item.errores === 1 ? '' : 'es'} · {item.cumplimiento}% OK
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Operator Critical Error Ranking */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Operadores con Focos de Coaching
            </h2>
            <p className="text-xs text-slate-500">
              Desglose de errores críticos acumulados por operador
            </p>
          </div>

          {metrics.operatorRanking.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-400 text-xs">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mb-2" />
              Ningún operador registra errores críticos.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 overflow-y-auto max-h-72">
              {metrics.operatorRanking.map((op) => (
                <button
                  key={op.operador}
                  type="button"
                  onClick={() =>
                    setOperatorFilter(operatorFilter === op.operador ? 'ALL' : op.operador)
                  }
                  className={`w-full py-3 px-2 text-left flex items-center justify-between gap-3 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer ${
                    operatorFilter === op.operador ? 'bg-blue-50/60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {op.operador}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      Res: {op.resolucion} · Reg: {op.registro} · Gest: {op.gestion}
                    </div>
                  </div>
                  <div className="text-xs font-mono tabular-nums font-bold text-rose-700 shrink-0">
                    {op.totalCriticalFails} falla{op.totalCriticalFails === 1 ? '' : 's'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Segmented Filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'ALL', label: 'Todos los criterios' },
                { id: 'resolucion', label: 'Resolución' },
                { id: 'registroEnSistemas', label: 'Registro en Sistemas' },
                { id: 'gestionRelacionada', label: 'Gestión Relacionada' }
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCriterionFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  criterionFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={onlyWithErrors}
              onChange={(e) => setOnlyWithErrors(e.target.checked)}
              className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
            />
            <span>Mostrar solo chats con error crítico</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar observación IA, DNI u operador..."
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          <select
            value={operatorFilter}
            onChange={(e) => setOperatorFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
          >
            <option value="ALL">Todos los operadores</option>
            {operatorsList.map((op) => (
              <option key={op} value={op}>{op}</option>
            ))}
          </select>

          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
          >
            <option value="ALL">Todos los canales</option>
            {channelsList.map((ch) => (
              <option key={ch} value={ch}>{ch}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Detailed Findings List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Detalle de Hallazgos y Observaciones de la IA
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredAudits.length} chat{filteredAudits.length === 1 ? '' : 's'}
          </span>
        </div>

        {filteredAudits.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              No se encontraron chats para los filtros seleccionados.
            </p>
            <button
              type="button"
              onClick={() => {
                setCriterionFilter('ALL');
                setOperatorFilter('ALL');
                setChannelFilter('ALL');
                setSearchQuery('');
                setOnlyWithErrors(false);
              }}
              className="text-xs font-semibold text-brand-blue hover:underline cursor-pointer"
            >
              Ver todos los chats auditados
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredAudits.map((entry) => {
              const criticalEntries: Array<{
                key: Exclude<CriticalCriterionFilter, 'ALL'>;
                label: string;
                status: string;
                observacion: string;
              }> = [
                {
                  key: 'resolucion',
                  label: CRITERION_LABELS.resolucion,
                  status: entry.errorCritico.resolucion.status,
                  observacion: entry.errorCritico.resolucion.observacion
                },
                {
                  key: 'registroEnSistemas',
                  label: CRITERION_LABELS.registroEnSistemas,
                  status: entry.errorCritico.registroEnSistemas.status,
                  observacion: entry.errorCritico.registroEnSistemas.observacion
                },
                {
                  key: 'gestionRelacionada',
                  label: CRITERION_LABELS.gestionRelacionada,
                  status: entry.errorCritico.gestionRelacionada.status,
                  observacion: entry.errorCritico.gestionRelacionada.observacion
                }
              ];

              const visibleCriteria = criticalEntries.filter((c) => {
                if (criterionFilter !== 'ALL' && c.key !== criterionFilter) return false;
                if (onlyWithErrors && c.status !== 'Incorrecto') return false;
                return true;
              });

              const failCount = criticalEntries.filter((c) => c.status === 'Incorrecto').length;

              return (
                <div key={entry.id} className="p-5 space-y-4">
                  {/* Top Row Metadata */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900">
                          {entry.operadorAuditado}
                        </h3>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            failCount > 0 || entry.tuvoCritico === 'Sí' ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {failCount > 0 || entry.tuvoCritico === 'Sí'
                            ? `Tuvo Crítico: Sí (${failCount} falla${failCount === 1 ? '' : 's'})`
                            : 'Tuvo Crítico: No'}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs font-medium text-brand-blue">
                          En Sistemas: {entry.figuraEnSistemas || 'Sí'}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-xs font-medium text-slate-600">
                          Riesgo Churn: {entry.riesgoChurn || 'Bajo'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 font-mono tabular-nums">
                        <span>{entry.fechaConversacion} {entry.horaConversacion}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{entry.canalAuditado}</span>
                        <span aria-hidden="true">·</span>
                        <span>DNI {maskDniForDisplay(entry.dniCliente) || 'N/A'}</span>
                        <span aria-hidden="true">·</span>
                        <span>Puntaje {(entry.overallScore * 100).toFixed(1)}%</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {entry.fullAudit && onOpenAudit && (
                        <button
                          type="button"
                          onClick={() => onOpenAudit(entry.fullAudit!)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Abrir Formulario</span>
                        </button>
                      )}
                      {entry.fullAudit && (
                        <button
                          type="button"
                          onClick={() => void (loadFullAudit ? loadFullAudit(entry.fullAudit!) : Promise.resolve(entry.fullAudit!)).then(exportChatAuditPDF)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-blue hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Critical Criteria Observations */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {visibleCriteria.map((crit) => {
                      const isFail = crit.status === 'Incorrecto';
                      const isNa = crit.status === 'N/A';

                      return (
                        <div
                          key={crit.key}
                          className={`p-3.5 rounded-lg border space-y-1.5 ${
                            isFail
                              ? 'bg-rose-50/50 border-rose-200'
                              : isNa
                                ? 'bg-slate-50 border-slate-200'
                                : 'bg-emerald-50/40 border-emerald-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {crit.label}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                isFail
                                  ? 'text-rose-700'
                                  : isNa
                                    ? 'text-slate-500'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {crit.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {crit.observacion?.trim() || 'Sin observación registrada.'}
                          </p>
                        </div>
                      );
                    })}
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
