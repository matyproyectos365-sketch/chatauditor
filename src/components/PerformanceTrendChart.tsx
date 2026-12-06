import React, { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine
} from 'recharts';
import { TrendingUp, TrendingDown, Award, Filter, Target, Calendar, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { ChatAudit } from '../types';
import { maskDniForDisplay } from '../utils/piiMask';

export interface AuditHistoryRecord {
  id: string;
  date: string;
  displayDate: string;
  operador: string;
  dniCliente: string;
  canal: string;
  overallScore: number;
  scorePercentage: number;
  passed: boolean;
}

interface PerformanceTrendChartProps {
  currentAudit?: ChatAudit | null;
  fromMonth?: string; // 'YYYY-MM' | ''
  toMonth?: string;   // 'YYYY-MM' | ''
  onClearDateRange?: () => void;
}

const DEFAULT_HISTORICAL_DATA: AuditHistoryRecord[] = [
  { id: 'bo-101', date: '2026-10-20', displayDate: '20 Oct', operador: 'Bot - Centofanti Matias', dniCliente: '00567890', canal: 'WhatsApp IN', overallScore: 0.92, scorePercentage: 92.0, passed: true },
  { id: 'bo-102', date: '2026-10-22', displayDate: '22 Oct', operador: 'Bot - Alvarez Velasco Francesca Pamela', dniCliente: '00441203', canal: 'Webchat', overallScore: 0.88, scorePercentage: 88.0, passed: true },
  { id: 'bo-103', date: '2026-10-24', displayDate: '24 Oct', operador: 'Bot - Romano Julian', dniCliente: '00123987', canal: 'WhatsApp OUT', overallScore: 0.76, scorePercentage: 76.0, passed: false },
  { id: 'bo-104', date: '2026-10-27', displayDate: '27 Oct', operador: 'Bot - Raso Melisa', dniCliente: '00002938', canal: 'Instagram', overallScore: 0.94, scorePercentage: 94.0, passed: true },
  { id: 'bo-105', date: '2026-10-30', displayDate: '30 Oct', operador: 'Bot - Centofanti Matias', dniCliente: '00441002', canal: 'WhatsApp WAme', overallScore: 0.90, scorePercentage: 90.0, passed: true },
  { id: 'bo-106', date: '2026-11-02', displayDate: '02 Nov', operador: 'Bot - Romano Julian', dniCliente: '00884120', canal: 'Webchat', overallScore: 0.86, scorePercentage: 86.0, passed: true },
  { id: 'bo-107', date: '2026-11-05', displayDate: '05 Nov', operador: 'Bot - Alvarez Velasco Francesca Pamela', dniCliente: '00229183', canal: 'Facebook y FB Messenger', overallScore: 0.95, scorePercentage: 95.0, passed: true },
  { id: 'bo-108', date: '2026-11-08', displayDate: '08 Nov', operador: 'Bot - Fidalgo Yamila Ayelen', dniCliente: '00991044', canal: 'WhatsApp IN', overallScore: 0.81, scorePercentage: 81.0, passed: false },
  { id: 'bo-109', date: '2026-11-12', displayDate: '12 Nov', operador: 'Bot - Raso Melisa', dniCliente: '00778219', canal: 'WhatsApp IN', overallScore: 0.91, scorePercentage: 91.0, passed: true },
];

export const PerformanceTrendChart: React.FC<PerformanceTrendChartProps> = ({
  currentAudit,
  fromMonth = '',
  toMonth = '',
  onClearDateRange
}) => {
  const [history, setHistory] = useState<AuditHistoryRecord[]>(() => {
    try {
      const saved = localStorage.getItem('bo_chat_audit_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error("Error loading saved audit history:", e);
    }
    return DEFAULT_HISTORICAL_DATA;
  });

  const [selectedOperador, setSelectedOperador] = useState<string>('ALL');
  const [showTargetLine, setShowTargetLine] = useState<boolean>(true);

  useEffect(() => {
    if (!currentAudit) return;

    const currentScore = typeof currentAudit.overallScore === 'number' ? currentAudit.overallScore : 0;
    const scorePct = Math.round(currentScore * 1000) / 10;
    const operadorName = currentAudit.operadorAuditado?.trim() || 'Bot - Sin asignar';
    const dni = currentAudit.dniCliente?.trim() || 'Sin DNI';
    const dateStr = currentAudit.fechaConversacion || new Date().toISOString().split('T')[0];

    const newRecord: AuditHistoryRecord = {
      id: `bo-live-${Date.now()}`,
      date: dateStr,
      displayDate: 'Hoy (' + new Date().toLocaleDateString('es-AR', { day: '2-digit', month: 'short' }) + ')',
      operador: operadorName,
      dniCliente: dni,
      canal: currentAudit.canalAuditado || 'WhatsApp IN',
      overallScore: currentScore,
      scorePercentage: scorePct,
      passed: currentScore >= 0.85
    };

    setHistory(prev => {
      const existingIdx = prev.findIndex(
        item => item.dniCliente === dni && item.operador === operadorName && item.date === dateStr
      );
      let updated: AuditHistoryRecord[];
      if (existingIdx >= 0) {
        updated = [...prev];
        updated[existingIdx] = newRecord;
      } else {
        updated = [...prev, newRecord];
      }

      try {
        localStorage.setItem('bo_chat_audit_history', JSON.stringify(updated));
      } catch (err) {
        console.error("Failed to persist history:", err);
      }
      return updated;
    });
  }, [currentAudit]);

  const dateFilteredHistory = useMemo(() => {
    if (!fromMonth && !toMonth) return history;
    return history.filter((h) => {
      const monthKey = (h.date || '').trim().slice(0, 7);
      if (!monthKey) return true;
      if (fromMonth && monthKey < fromMonth) return false;
      if (toMonth && monthKey > toMonth) return false;
      return true;
    });
  }, [history, fromMonth, toMonth]);

  const operadoresList = useMemo(() => {
    const set = new Set<string>();
    dateFilteredHistory.forEach(h => {
      if (h.operador) set.add(h.operador);
    });
    return Array.from(set).sort();
  }, [dateFilteredHistory]);

  const effectiveOperador = useMemo(() => {
    if (selectedOperador === 'ALL') return 'ALL';
    return operadoresList.includes(selectedOperador) ? selectedOperador : 'ALL';
  }, [selectedOperador, operadoresList]);

  const filteredData = useMemo(() => {
    if (effectiveOperador === 'ALL') return dateFilteredHistory;
    return dateFilteredHistory.filter(h => h.operador === effectiveOperador);
  }, [dateFilteredHistory, effectiveOperador]);

  const stats = useMemo(() => {
    if (filteredData.length === 0) {
      return { avgScore: 0, passRate: 0, totalCount: 0, trendDiff: 0, isPositiveTrend: true };
    }

    const totalCount = filteredData.length;
    const sumScore = filteredData.reduce((acc, item) => acc + item.scorePercentage, 0);
    const avgScore = Math.round((sumScore / totalCount) * 10) / 10;

    const passedCount = filteredData.filter(item => item.passed).length;
    const passRate = Math.round((passedCount / totalCount) * 100);

    let trendDiff = 0;
    let isPositiveTrend = true;

    if (filteredData.length >= 2) {
      const recent = filteredData.slice(-3);
      const older = filteredData.slice(0, -3);

      const recentAvg = recent.reduce((a, b) => a + b.scorePercentage, 0) / recent.length;
      const olderAvg = older.length > 0 ? older.reduce((a, b) => a + b.scorePercentage, 0) / older.length : recentAvg;

      trendDiff = Math.round((recentAvg - olderAvg) * 10) / 10;
      isPositiveTrend = trendDiff >= 0;
    }

    return { avgScore, passRate, totalCount, trendDiff, isPositiveTrend };
  }, [filteredData]);

  const handleResetHistory = () => {
    setHistory(DEFAULT_HISTORICAL_DATA);
    try {
      localStorage.setItem('bo_chat_audit_history', JSON.stringify(DEFAULT_HISTORICAL_DATA));
    } catch (err) {
      console.error("Error clearing storage:", err);
    }
  };

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data: AuditHistoryRecord = payload[0].payload;
      return (
        <div className="bg-slate-900 text-white p-3.5 rounded-xl border border-slate-700 text-xs space-y-1.5 z-50">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1.5">
            <span className="font-semibold text-slate-300">{data.displayDate}</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">DNI {data.dniCliente === 'Sin DNI' ? data.dniCliente : maskDniForDisplay(data.dniCliente)}</span>
          </div>
          <div className="text-sm font-semibold text-white">{data.operador}</div>
          <div className="text-xs text-slate-300">
            Canal: <span className="font-medium text-white">{data.canal}</span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1">
            <span className="text-slate-400">Puntaje:</span>
            <span className={`font-mono tabular-nums font-bold text-sm ${data.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
              {data.scorePercentage.toFixed(1)}%
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  const RenderCustomDot = (props: any) => {
    const { cx, cy, payload } = props;
    if (!cx || !cy || !payload) return null;
    const isPassed = payload.scorePercentage >= 85;

    return (
      <circle
        cx={cx}
        cy={cy}
        r={5}
        stroke={isPassed ? '#059669' : '#dc2626'}
        strokeWidth={2}
        fill={isPassed ? '#16a34a' : '#ef4444'}
        className="cursor-pointer"
      />
    );
  };

  return (
    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h3 className="text-lg font-bold text-slate-900 tracking-tight">
            Tendencias de Calidad por Operador BOT
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Evolución histórica de auditorías de chat BO y cumplimiento de objetivo (85%)
            {(fromMonth || toMonth) && (
              <span className="font-mono tabular-nums text-slate-600">
                {' '}· Período {fromMonth || 'Inicio'} a {toMonth || 'Actualidad'}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={effectiveOperador}
              onChange={(e) => setSelectedOperador(e.target.value)}
              className="bg-transparent font-medium text-slate-800 outline-none cursor-pointer max-w-[220px]"
            >
              <option value="ALL">Todos los operadores ({dateFilteredHistory.length})</option>
              {operadoresList.map(op => (
                <option key={op} value={op}>{op}</option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowTargetLine(!showTargetLine)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showTargetLine
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-emerald-600" />
            <span>Meta 85%</span>
          </button>

          <button
            type="button"
            onClick={handleResetHistory}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            title="Restablecer historial de muestra"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-brand-blue" /> Promedio Calidad
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stats.avgScore.toFixed(1)}%
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Cumplimiento Target
          </div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {stats.passRate}%
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-500" /> Chats Auditados
          </div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stats.totalCount}
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-1">
          <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            {stats.isPositiveTrend ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
            )}
            Tendencia Reciente
          </div>
          <div className={`text-2xl font-bold font-mono tabular-nums ${stats.isPositiveTrend ? 'text-emerald-700' : 'text-rose-700'}`}>
            {stats.isPositiveTrend ? `+${stats.trendDiff}%` : `${stats.trendDiff}%`}
          </div>
        </div>
      </div>

      <div className="p-4 border border-slate-200 rounded-xl bg-white">
        {filteredData.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center space-y-2 text-slate-500">
            <AlertTriangle className="w-7 h-7 text-amber-500" />
            <p className="text-sm font-medium">
              {fromMonth || toMonth
                ? 'No se encontraron chats auditados en el rango de fechas seleccionado.'
                : 'No se encontraron chats auditados para este operador.'}
            </p>
            <div className="flex items-center gap-3">
              {effectiveOperador !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedOperador('ALL')}
                  className="text-xs text-brand-blue font-semibold hover:underline cursor-pointer"
                >
                  Ver todos los operadores
                </button>
              )}
              {(fromMonth || toMonth) && onClearDateRange && (
                <button
                  type="button"
                  onClick={onClearDateRange}
                  className="text-xs text-brand-blue font-semibold hover:underline cursor-pointer"
                >
                  Ver todo el histórico
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full h-72 min-w-0">
            <ResponsiveContainer
              width="100%"
              height={288}
              minWidth={0}
              initialDimension={{ width: 640, height: 288 }}
            >
              <LineChart data={filteredData} margin={{ top: 16, right: 20, left: -15, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="displayDate"
                  tick={{ fontSize: 11, fill: '#64748b', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  domain={[50, 100]}
                  tickFormatter={(val) => `${val}%`}
                  tick={{ fontSize: 11, fill: '#64748b', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  verticalAlign="top"
                  height={32}
                  formatter={(value) => <span className="text-xs font-semibold text-slate-700">{value}</span>}
                />

                {showTargetLine && (
                  <ReferenceLine
                    y={85}
                    stroke="#16a34a"
                    strokeDasharray="5 5"
                    strokeWidth={2}
                    label={{
                      value: 'Objetivo 85%',
                      fill: '#15803d',
                      position: 'insideTopRight',
                      fontSize: 11,
                      fontWeight: 600
                    }}
                  />
                )}

                <Line
                  type="monotone"
                  dataKey="scorePercentage"
                  name={effectiveOperador === 'ALL' ? 'Puntaje de Monitoreo BO' : effectiveOperador}
                  stroke="#1E40AF"
                  strokeWidth={2.5}
                  dot={<RenderCustomDot />}
                  activeDot={{ r: 7, stroke: '#1E40AF', strokeWidth: 2, fill: '#3b82f6' }}
                  animationDuration={600}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
