import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  Cell
} from 'recharts';
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldCheck,
  Users
} from 'lucide-react';
import { ChatAudit } from '../types';
import {
  StoredAuditSummary,
  loadStoredAudits,
  resetStoredAudits,
  resolveAuditMetrics
} from '../utils/auditStorage';
import { exportChatAuditPDF } from '../utils/pdfExport';
import { downloadBlob } from '../utils/fileDownload';
import { maskDniForDisplay } from '../utils/piiMask';

interface OperatorRankingProps {
  onOpenAudit?: (audit: ChatAudit) => void;
  refreshTrigger?: number;
  /** Trae la auditoría completa (con el chat) si la lista vino sin el texto. */
  loadFullAudit?: (audit: ChatAudit) => Promise<ChatAudit>;
}

type ChartMode = 'INTEGRAL' | 'SCORE_ONLY' | 'BLOCKS';
type SortKey = 'SCORE_DESC' | 'SCORE_ASC' | 'AUDITS_DESC' | 'CRITICAL_DESC';

interface OperatorAggregate {
  operador: string;
  shortName: string;
  totalChats: number;
  avgScorePct: number;
  criticalCleanRate: number; // % of chats with 0 critical errors
  totalCriticalErrors: number;
  slaRate: number;
  profesionalismoRate: number;
  procesosProductoRate: number;
  sistemasRate: number;
  passRate: number; // % of chats >= 85%
  canales: string[];
  empresas: string[];
  audits: StoredAuditSummary[];
}

const formatShortOperatorName = (fullName: string): string => {
  const cleaned = fullName.replace(/^Bot\s*-\s*/i, '').trim();
  const parts = cleaned.split(/\s+/);
  if (parts.length <= 1) return cleaned;
  const surname = parts[0];
  const initial = parts[1]?.charAt(0)?.toUpperCase() || '';
  return `${surname} ${initial}.`;
};

export const OperatorRanking: React.FC<OperatorRankingProps> = ({
  onOpenAudit,
  refreshTrigger = 0,
  loadFullAudit
}) => {
  const [audits, setAudits] = useState<StoredAuditSummary[]>(() => loadStoredAudits());
  const [chartMode, setChartMode] = useState<ChartMode>('INTEGRAL');
  const [sortBy, setSortBy] = useState<SortKey>('SCORE_DESC');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedOperator, setSelectedOperator] = useState<string | null>(null);

  React.useEffect(() => {
    setAudits(loadStoredAudits());
  }, [refreshTrigger]);

  const channelsList = useMemo(() => {
    const s = new Set<string>();
    audits.forEach((a) => {
      if (a.canalAuditado) s.add(a.canalAuditado);
    });
    return Array.from(s).sort();
  }, [audits]);

  const companiesList = useMemo(() => {
    const s = new Set<string>();
    audits.forEach((a) => {
      if (a.empresaAuditora) s.add(a.empresaAuditora);
    });
    return Array.from(s).sort();
  }, [audits]);

  const filteredAudits = useMemo(() => {
    return audits.filter((a) => {
      if (channelFilter !== 'ALL' && a.canalAuditado !== channelFilter) return false;
      if (companyFilter !== 'ALL' && a.empresaAuditora !== companyFilter) return false;
      return true;
    });
  }, [audits, channelFilter, companyFilter]);

  const operatorRankings = useMemo(() => {
    const map = new Map<
      string,
      {
        operador: string;
        audits: StoredAuditSummary[];
        scoreSum: number;
        cleanCriticalCount: number;
        totalCriticalErrors: number;
        slaOkCount: number;
        profSum: number;
        procProdSum: number;
        sistemasSum: number;
        passCount: number;
        canales: Set<string>;
        empresas: Set<string>;
      }
    >();

    filteredAudits.forEach((a) => {
      const name = a.operadorAuditado?.trim() || 'Bot - Sin asignar';
      const resolved = resolveAuditMetrics(a);
      const resFail = a.errorCritico.resolucion?.status === 'Incorrecto' ? 1 : 0;
      const regFail = a.errorCritico.registroEnSistemas?.status === 'Incorrecto' ? 1 : 0;
      const gesFail = a.errorCritico.gestionRelacionada?.status === 'Incorrecto' ? 1 : 0;
      const critCount = resFail + regFail + gesFail;
      const scorePct = (typeof a.overallScore === 'number' ? a.overallScore : 0) * 100;

      const current = map.get(name) || {
        operador: name,
        audits: [],
        scoreSum: 0,
        cleanCriticalCount: 0,
        totalCriticalErrors: 0,
        slaOkCount: 0,
        profSum: 0,
        procProdSum: 0,
        sistemasSum: 0,
        passCount: 0,
        canales: new Set<string>(),
        empresas: new Set<string>()
      };

      current.audits.push(a);
      current.scoreSum += scorePct;
      if (critCount === 0) current.cleanCriticalCount += 1;
      current.totalCriticalErrors += critCount;
      if (resolved.slaOk) current.slaOkCount += 1;
      current.profSum += resolved.profesionalismoRate;
      current.procProdSum += resolved.procesosProductoRate;
      current.sistemasSum += resolved.sistemasRate;
      if (scorePct >= 85) current.passCount += 1;
      if (a.canalAuditado) current.canales.add(a.canalAuditado);
      if (a.empresaAuditora) current.empresas.add(a.empresaAuditora);

      map.set(name, current);
    });

    const q = searchQuery.trim().toLowerCase();

    const list: OperatorAggregate[] = Array.from(map.values())
      .filter((item) => !q || item.operador.toLowerCase().includes(q))
      .map((item) => {
        const n = item.audits.length || 1;
        return {
          operador: item.operador,
          shortName: formatShortOperatorName(item.operador),
          totalChats: item.audits.length,
          avgScorePct: Math.round((item.scoreSum / n) * 10) / 10,
          criticalCleanRate: Math.round((item.cleanCriticalCount / n) * 100),
          totalCriticalErrors: item.totalCriticalErrors,
          slaRate: Math.round((item.slaOkCount / n) * 100),
          profesionalismoRate: Math.round(item.profSum / n),
          procesosProductoRate: Math.round(item.procProdSum / n),
          sistemasRate: Math.round(item.sistemasSum / n),
          passRate: Math.round((item.passCount / n) * 100),
          canales: Array.from(item.canales),
          empresas: Array.from(item.empresas),
          audits: item.audits.sort((x, y) =>
            `${y.fechaConversacion} ${y.horaConversacion}`.localeCompare(
              `${x.fechaConversacion} ${x.horaConversacion}`
            )
          )
        };
      });

    list.sort((a, b) => {
      if (sortBy === 'SCORE_DESC') return b.avgScorePct - a.avgScorePct;
      if (sortBy === 'SCORE_ASC') return a.avgScorePct - b.avgScorePct;
      if (sortBy === 'AUDITS_DESC') return b.totalChats - a.totalChats || b.avgScorePct - a.avgScorePct;
      return b.criticalCleanRate - a.criticalCleanRate || b.avgScorePct - a.avgScorePct;
    });

    return list;
  }, [filteredAudits, searchQuery, sortBy]);

  const teamStats = useMemo(() => {
    if (operatorRankings.length === 0) {
      return {
        operatorCount: 0,
        totalChats: 0,
        teamAvgScore: 0,
        teamCriticalCleanRate: 0,
        topOperator: null as OperatorAggregate | null
      };
    }

    const totalChats = operatorRankings.reduce((acc, op) => acc + op.totalChats, 0);
    const weightedScore =
      operatorRankings.reduce((acc, op) => acc + op.avgScorePct * op.totalChats, 0) /
      (totalChats || 1);
    const weightedCriticalClean =
      operatorRankings.reduce((acc, op) => acc + op.criticalCleanRate * op.totalChats, 0) /
      (totalChats || 1);

    const byScoreDesc = [...operatorRankings].sort((a, b) => b.avgScorePct - a.avgScorePct);

    return {
      operatorCount: operatorRankings.length,
      totalChats,
      teamAvgScore: Math.round(weightedScore * 10) / 10,
      teamCriticalCleanRate: Math.round(weightedCriticalClean),
      topOperator: byScoreDesc[0] || null
    };
  }, [operatorRankings]);

  const handleReset = () => {
    setAudits(resetStoredAudits());
    setChannelFilter('ALL');
    setCompanyFilter('ALL');
    setSearchQuery('');
    setSelectedOperator(null);
  };

  const exportRankingCSV = () => {
    const escapeCell = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows: Array<Array<string | number>> = [
      [
        'Puesto',
        'Operador Auditado',
        'Chats Auditados',
        'Puntaje Promedio (%)',
        'Sin Error Crítico (%)',
        'Errores Críticos Totales',
        'SLA OK (%)',
        'Profesionalismo (%)',
        'Procesos y Producto (%)',
        'Sistemas (%)',
        'Tasa Meta >= 85% (%)',
        'Canales'
      ],
      ...operatorRankings.map((op, index) => [
        index + 1,
        op.operador,
        op.totalChats,
        op.avgScorePct.toFixed(1),
        op.criticalCleanRate,
        op.totalCriticalErrors,
        op.slaRate,
        op.profesionalismoRate,
        op.procesosProductoRate,
        op.sistemasRate,
        op.passRate,
        op.canales.join(' / ')
      ])
    ];

    const csv = '\uFEFF' + rows.map((r) => r.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `ranking_operadores_bo_${new Date().toISOString().split('T')[0]}.csv`);
  };

  const CustomComparisonTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const op: OperatorAggregate = payload[0].payload;

    return (
      <div className="bg-slate-900 text-white p-3.5 rounded-xl border border-slate-700 text-xs space-y-2 min-w-[230px]">
        <div className="border-b border-slate-800 pb-1.5">
          <div className="font-semibold text-white">{op.operador}</div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
            {op.totalChats} chat{op.totalChats === 1 ? '' : 's'} auditado{op.totalChats === 1 ? '' : 's'}
          </div>
        </div>
        <div className="space-y-1 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Puntaje Promedio</span>
            <span className={`font-bold ${op.avgScorePct >= 85 ? 'text-emerald-400' : 'text-amber-400'}`}>
              {op.avgScorePct.toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Sin Error Crítico</span>
            <span className="font-semibold text-sky-400">{op.criticalCleanRate}%</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Cumplimiento SLA</span>
            <span className="font-semibold text-teal-400">{op.slaRate}%</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Profesionalismo</span>
            <span className="font-semibold text-indigo-300">{op.profesionalismoRate}%</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-300 font-sans">Procesos y Producto</span>
            <span className="font-semibold text-slate-200">{op.procesosProductoRate}%</span>
          </div>
        </div>
      </div>
    );
  };

  const getScoreClassification = (avgScore: number) => {
    if (avgScore >= 90) {
      return { label: 'Destacado', textClass: 'text-emerald-700' };
    }
    if (avgScore >= 85) {
      return { label: 'En objetivo', textClass: 'text-brand-blue' };
    }
    return { label: 'Requiere coaching', textClass: 'text-rose-700' };
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Ranking de Operadores BO
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Comparativa de desempeño promedio, cumplimiento sin errores críticos, SLA, profesionalismo y dominio de procesos.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={exportRankingCSV}
            disabled={operatorRankings.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            <Users className="w-3.5 h-3.5 text-slate-400" />
            Operadores Evaluados
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {teamStats.operatorCount}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {teamStats.totalChats} chat{teamStats.totalChats === 1 ? '' : 's'} auditado{teamStats.totalChats === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-600" />
            Líder de Calidad
          </div>
          <div className="text-sm font-bold text-slate-900 truncate pt-1" title={teamStats.topOperator?.operador || ''}>
            {teamStats.topOperator ? teamStats.topOperator.operador : 'Sin registros'}
          </div>
          <div className="text-xs text-emerald-700 font-semibold font-mono tabular-nums">
            {teamStats.topOperator ? `${teamStats.topOperator.avgScorePct.toFixed(1)}% promedio` : '—'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-brand-blue" />
            Promedio Equipo BO
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              teamStats.teamAvgScore >= 85 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {teamStats.teamAvgScore.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Objetivo operativo: 85.0%
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-brand-blue" />
            Sin Error Crítico
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {teamStats.teamCriticalCleanRate}%
          </div>
          <div className="text-xs text-slate-500">
            Chats libres de desvíos críticos
          </div>
        </div>
      </div>

      {/* Filters & Chart View Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'INTEGRAL', label: 'Comparativa Integral' },
                { id: 'SCORE_ONLY', label: 'Puntaje Promedio' },
                { id: 'BLOCKS', label: 'Desglose por Bloques' }
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setChartMode(mode.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartMode === mode.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 whitespace-nowrap">Ordenar por:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            >
              <option value="SCORE_DESC">Mayor puntaje promedio</option>
              <option value="SCORE_ASC">Menor puntaje promedio</option>
              <option value="AUDITS_DESC">Mayor cantidad de chats</option>
              <option value="CRITICAL_DESC">Mejor cumplimiento crítico</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar operador..."
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
            />
          </div>

          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
          >
            <option value="ALL">Todos los canales</option>
            {channelsList.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>

          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
          >
            <option value="ALL">Todas las empresas</option>
            {companiesList.map((comp) => (
              <option key={comp} value={comp}>
                {comp}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Comparative Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Gráfico Comparativo de Desempeño por Operador
            </h2>
            <p className="text-xs text-slate-500">
              {chartMode === 'INTEGRAL'
                ? 'Comparación de Puntaje Promedio, Cumplimiento Sin Error Crítico y SLA por operador.'
                : chartMode === 'SCORE_ONLY'
                  ? 'Puntaje general promedio respecto al objetivo operativo del 85%.'
                  : 'Desglose comparativo entre Profesionalismo, Procesos/Producto y Sistemas.'}
            </p>
          </div>
          {selectedOperator && (
            <button
              type="button"
              onClick={() => setSelectedOperator(null)}
              className="text-xs font-semibold text-brand-blue hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Limpiar selección ({formatShortOperatorName(selectedOperator)})
            </button>
          )}
        </div>

        {operatorRankings.length === 0 ? (
          <div className="h-72 flex flex-col items-center justify-center text-center space-y-2 text-slate-400">
            <Users className="w-7 h-7 text-slate-300" />
            <p className="text-sm font-medium text-slate-600">
              No hay operadores que coincidan con los filtros actuales.
            </p>
            <button
              type="button"
              onClick={() => {
                setChannelFilter('ALL');
                setCompanyFilter('ALL');
                setSearchQuery('');
              }}
              className="text-xs font-semibold text-brand-blue hover:underline cursor-pointer"
            >
              Restablecer filtros
            </button>
          </div>
        ) : (
          <div className="w-full h-80 min-w-0">
            <ResponsiveContainer
              width="100%"
              height={320}
              minWidth={0}
              initialDimension={{ width: 640, height: 320 }}
            >
              <BarChart
                data={operatorRankings}
                margin={{ top: 16, right: 20, left: -12, bottom: 12 }}
                onClick={(state: any) => {
                  const clicked = state?.activePayload?.[0]?.payload as OperatorAggregate | undefined;
                  if (clicked) {
                    setSelectedOperator((prev) =>
                      prev === clicked.operador ? null : clicked.operador
                    );
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <Tooltip content={<CustomComparisonTooltip />} cursor={{ fill: '#f1f5f9' }} />
                <Legend
                  verticalAlign="top"
                  height={36}
                  formatter={(value) => (
                    <span className="text-xs font-medium text-slate-700">{value}</span>
                  )}
                />

                <ReferenceLine
                  y={85}
                  stroke="#16a34a"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: 'Meta 85%',
                    fill: '#15803d',
                    position: 'insideTopRight',
                    fontSize: 11,
                    fontWeight: 600
                  }}
                />

                {chartMode === 'INTEGRAL' && (
                  <>
                    <Bar
                      dataKey="avgScorePct"
                      name="Puntaje Promedio (%)"
                      fill="#1E40AF"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="criticalCleanRate"
                      name="Sin Error Crítico (%)"
                      fill="#0EA5E9"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="slaRate"
                      name="SLA OK (%)"
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </>
                )}

                {chartMode === 'SCORE_ONLY' && (
                  <Bar
                    dataKey="avgScorePct"
                    name="Puntaje Promedio (%)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={52}
                  >
                    {operatorRankings.map((op) => (
                      <Cell
                        key={op.operador}
                        fill={op.avgScorePct >= 85 ? '#16A34A' : op.avgScorePct >= 75 ? '#D97706' : '#DC2626'}
                      />
                    ))}
                  </Bar>
                )}

                {chartMode === 'BLOCKS' && (
                  <>
                    <Bar
                      dataKey="profesionalismoRate"
                      name="Profesionalismo (%)"
                      fill="#4F46E5"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="procesosProductoRate"
                      name="Procesos y Producto (%)"
                      fill="#0284C7"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="sistemasRate"
                      name="Sistemas (%)"
                      fill="#0D9488"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Operator Leaderboard Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Tabla Comparativa de Métricas Clave
            </h2>
            <p className="text-xs text-slate-500">
              Haz clic en un operador para ver el historial individual de chats auditados.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
            {operatorRankings.length} operador{operatorRankings.length === 1 ? '' : 'es'}
          </span>
        </div>

        {operatorRankings.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No se encontraron operadores con los criterios seleccionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 pl-5 pr-2 w-12">#</th>
                  <th className="py-3 px-3">Operador Auditado</th>
                  <th className="py-3 px-3 text-right">Chats</th>
                  <th className="py-3 px-3 text-right">Puntaje Prom.</th>
                  <th className="py-3 px-3 text-right">Sin Error Crítico</th>
                  <th className="py-3 px-3 text-right">SLA OK</th>
                  <th className="py-3 px-3 text-right">Profesionalismo</th>
                  <th className="py-3 px-3 text-right">Meta ≥85%</th>
                  <th className="py-3 pl-3 pr-5 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {operatorRankings.map((op, index) => {
                  const isExpanded = selectedOperator === op.operador;
                  const status = getScoreClassification(op.avgScorePct);

                  return (
                    <React.Fragment key={op.operador}>
                      <tr
                        onClick={() =>
                          setSelectedOperator(isExpanded ? null : op.operador)
                        }
                        className={`transition-colors cursor-pointer ${
                          isExpanded ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2 font-mono tabular-nums font-bold text-slate-500">
                          {String(index + 1).padStart(2, '0')}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {op.operador}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {op.empresas.join(' / ')} · {op.canales.join(', ')}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 font-medium">
                          {op.totalChats}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="inline-flex flex-col items-end gap-1">
                            <span
                              className={`font-mono tabular-nums font-bold ${
                                op.avgScorePct >= 85
                                  ? 'text-emerald-700'
                                  : op.avgScorePct >= 75
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                              }`}
                            >
                              {op.avgScorePct.toFixed(1)}%
                            </span>
                            <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${
                                  op.avgScorePct >= 85
                                    ? 'bg-emerald-600'
                                    : op.avgScorePct >= 75
                                      ? 'bg-amber-500'
                                      : 'bg-rose-600'
                                }`}
                                style={{ width: `${Math.min(100, op.avgScorePct)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {op.criticalCleanRate}%
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {op.slaRate}%
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {op.profesionalismoRate}%
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {op.passRate}%
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <span className={`font-semibold ${status.textClass}`}>
                            {status.label}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={9} className="px-5 py-4">
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-800">
                                  Chats auditados de {op.operador}
                                </span>
                                <span className="text-slate-500 font-mono tabular-nums">
                                  Procesos/Producto: {op.procesosProductoRate}% · Sistemas: {op.sistemasRate}%
                                </span>
                              </div>

                              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white overflow-hidden">
                                {op.audits.map((auditItem) => {
                                  const failCount = [
                                    auditItem.errorCritico.resolucion?.status,
                                    auditItem.errorCritico.registroEnSistemas?.status,
                                    auditItem.errorCritico.gestionRelacionada?.status
                                  ].filter((st) => st === 'Incorrecto').length;

                                  return (
                                    <div
                                      key={auditItem.id}
                                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                    >
                                      <div className="space-y-0.5">
                                        <div className="flex items-center gap-2 text-xs text-slate-800 font-medium">
                                          <span className="font-mono tabular-nums">
                                            {auditItem.fechaConversacion} {auditItem.horaConversacion}
                                          </span>
                                          <span className="text-slate-300" aria-hidden="true">·</span>
                                          <span>{auditItem.canalAuditado}</span>
                                          <span className="text-slate-300" aria-hidden="true">·</span>
                                          <span className="font-mono tabular-nums">
                                            DNI {maskDniForDisplay(auditItem.dniCliente) || 'N/A'}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 flex items-center gap-2">
                                          <span>Auditor: {auditItem.auditor}</span>
                                          <span className="text-slate-300" aria-hidden="true">·</span>
                                          <span
                                            className={`font-semibold ${
                                              failCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                                            }`}
                                          >
                                            {failCount > 0
                                              ? `${failCount} error${failCount > 1 ? 'es' : ''} crítico${failCount > 1 ? 's' : ''}`
                                              : 'Sin errores críticos'}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-3 shrink-0">
                                        <span
                                          className={`text-sm font-bold font-mono tabular-nums ${
                                            auditItem.overallScore >= 0.85
                                              ? 'text-emerald-700'
                                              : 'text-rose-700'
                                          }`}
                                        >
                                          {(auditItem.overallScore * 100).toFixed(1)}%
                                        </span>

                                        {auditItem.fullAudit && onOpenAudit && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onOpenAudit(auditItem.fullAudit!);
                                            }}
                                            className="flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                                          >
                                            <ExternalLink className="w-3 h-3" />
                                            <span>Abrir</span>
                                          </button>
                                        )}

                                        {auditItem.fullAudit && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void (loadFullAudit ? loadFullAudit(auditItem.fullAudit!) : Promise.resolve(auditItem.fullAudit!)).then(exportChatAuditPDF);
                                            }}
                                            className="flex items-center gap-1 px-2.5 py-1.5 bg-brand-blue hover:bg-blue-700 text-white rounded-md text-xs font-medium transition-colors cursor-pointer"
                                          >
                                            <FileDown className="w-3 h-3" />
                                            <span>PDF</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
