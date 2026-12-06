import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import {
  Download,
  Copy,
  Check,
  Search,
  Calendar,
  TrendingUp,
  TrendingDown,
  Minus,
  X
} from 'lucide-react';
import { ChatAudit, ChurnRiskLevel, YesNoStatus } from '../types';
import {
  AuditMetricsSummary,
  computeMetricsSummary,
  loadMonthlyChurnOverrides,
  loadStoredAudits,
  resolveAuditMetrics,
  StoredAuditSummary
} from '../utils/auditStorage';
import { AuditHistoryRecord } from './PerformanceTrendChart';
import { downloadBlob } from '../utils/fileDownload';

interface ExecutiveMonthlyReportProps {
  currentAudit?: ChatAudit | null;
  refreshTrigger?: number;
  fromMonth?: string; // 'YYYY-MM' | ''
  toMonth?: string;   // 'YYYY-MM' | ''
  onRangeChange?: (from: string, to: string) => void;
}

interface NormalizedAuditRecord {
  key: string;
  date: string;
  monthKey: string; // YYYY-MM
  operador: string;
  dniCliente: string;
  canal: string;
  scorePct: number; // 0 - 100
  hasPec: boolean;
  tuvoCritico: YesNoStatus;
  figuraEnSistemas: YesNoStatus;
  riesgoChurn: ChurnRiskLevel;
  clientePerdido: boolean;
  passed: boolean;
  metrics: AuditMetricsSummary;
}

interface QualityMetricsAggregate {
  slaRate: number;
  errorNoCriticoRate: number;
  profesionalismoRate: number;
  procesosProductoRate: number;
  sistemasRate: number;
}

interface MonthlyAggregate extends QualityMetricsAggregate {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  avgScorePct: number;
  totalAudits: number;
  uniqueOperators: number;
  passedCount: number;
  passRate: number;
  pecCount: number;
  clientesMes: number;
  clientesPerdidosMes: number;
  churnRatePct: number;
  highRiskCount: number;
  noCriticalInSystemsCount: number;
  deltaVsTarget: number;
  deltaMoM: number | null;
}

interface OperatorMonthlyRow extends QualityMetricsAggregate {
  operador: string;
  byMonth: Record<string, { avgPct: number; count: number; pecCount: number }>;
  activeAvgPct: number;
  activeCount: number;
  activePecCount: number;
  activePassedCount: number;
  activePassRate: number;
  activeLostClients: number;
  activeChurnPct: number;
  activeHighRiskCount: number;
  deltaVsTarget: number;
  status: 'CUMPLIDO' | 'SEGUIMIENTO' | 'BAJO_OBJETIVO';
}

const TARGET_SCORE = 85;

const SHORT_MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const FULL_MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
];

// Same baseline historical seed used by PerformanceTrendChart when localStorage has not been initialized yet
const FALLBACK_HISTORY_RECORDS: AuditHistoryRecord[] = [
  { id: 'bo-101', date: '2026-10-20', displayDate: '20 Oct', operador: 'Bot - Centofanti Matias', dniCliente: '00567890', canal: 'WhatsApp IN', overallScore: 0.92, scorePercentage: 92.0, passed: true },
  { id: 'bo-102', date: '2026-10-22', displayDate: '22 Oct', operador: 'Bot - Alvarez Velasco Francesca Pamela', dniCliente: '00441203', canal: 'Webchat', overallScore: 0.88, scorePercentage: 88.0, passed: true },
  { id: 'bo-103', date: '2026-10-24', displayDate: '24 Oct', operador: 'Bot - Romano Julian', dniCliente: '00123987', canal: 'WhatsApp OUT', overallScore: 0.76, scorePercentage: 76.0, passed: false },
  { id: 'bo-104', date: '2026-10-27', displayDate: '27 Oct', operador: 'Bot - Raso Melisa', dniCliente: '00002938', canal: 'Instagram', overallScore: 0.94, scorePercentage: 94.0, passed: true },
  { id: 'bo-105', date: '2026-10-30', displayDate: '30 Oct', operador: 'Bot - Centofanti Matias', dniCliente: '00441002', canal: 'WhatsApp WAme', overallScore: 0.90, scorePercentage: 90.0, passed: true },
  { id: 'bo-106', date: '2026-11-02', displayDate: '02 Nov', operador: 'Bot - Romano Julian', dniCliente: '00884120', canal: 'Webchat', overallScore: 0.86, scorePercentage: 86.0, passed: true },
  { id: 'bo-107', date: '2026-11-05', displayDate: '05 Nov', operador: 'Bot - Alvarez Velasco Francesca Pamela', dniCliente: '00229183', canal: 'Facebook y FB Messenger', overallScore: 0.95, scorePercentage: 95.0, passed: true },
  { id: 'bo-108', date: '2026-11-08', displayDate: '08 Nov', operador: 'Bot - Fidalgo Yamila Ayelen', dniCliente: '00991044', canal: 'WhatsApp IN', overallScore: 0.81, scorePercentage: 81.0, passed: false },
  { id: 'bo-109', date: '2026-11-12', displayDate: '12 Nov', operador: 'Bot - Raso Melisa', dniCliente: '00778219', canal: 'WhatsApp IN', overallScore: 0.91, scorePercentage: 91.0, passed: true }
];

function extractMonthKey(dateStr?: string): string {
  if (dateStr && /^\d{4}-\d{2}/.test(dateStr.trim())) {
    return dateStr.trim().slice(0, 7);
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabels(monthKey: string): { shortLabel: string; fullLabel: string } {
  const [yearStr, monthStr] = monthKey.split('-');
  const monthIdx = Math.max(0, Math.min(11, parseInt(monthStr, 10) - 1));
  if (Number.isNaN(monthIdx) || !yearStr) {
    return { shortLabel: monthKey, fullLabel: monthKey };
  }
  return {
    shortLabel: `${SHORT_MONTHS_ES[monthIdx]} ${yearStr}`,
    fullLabel: `${FULL_MONTHS_ES[monthIdx]} ${yearStr}`
  };
}

function hasCriticalError(errorCritico?: StoredAuditSummary['errorCritico']): boolean {
  if (!errorCritico) return false;
  return (
    errorCritico.resolucion?.status === 'Incorrecto' ||
    errorCritico.registroEnSistemas?.status === 'Incorrecto' ||
    errorCritico.gestionRelacionada?.status === 'Incorrecto'
  );
}

function buildDedupeKey(operador: string, date: string, dni: string): string {
  const cleanOp = (operador || 'sin-asignar').trim().toLowerCase();
  const cleanDate = (date || '').trim().slice(0, 10);
  const cleanDni = (dni || '').replace(/\D/g, '') || 'sin-dni';
  return `${cleanOp}|${cleanDate}|${cleanDni}`;
}

function loadUnifiedRecords(currentAudit?: ChatAudit | null): NormalizedAuditRecord[] {
  const recordMap = new Map<string, NormalizedAuditRecord>();

  // 1. Load trend history records (covers multi-month baseline e.g. Oct + Nov)
  let historyRecords: AuditHistoryRecord[] = FALLBACK_HISTORY_RECORDS;
  try {
    const savedHistory = localStorage.getItem('bo_chat_audit_history');
    if (savedHistory) {
      const parsed = JSON.parse(savedHistory);
      if (Array.isArray(parsed) && parsed.length > 0) {
        historyRecords = parsed;
      }
    }
  } catch (err) {
    console.error('Error reading audit history for executive report:', err);
  }

  for (const h of historyRecords) {
    const date = h.date || new Date().toISOString().split('T')[0];
    const operador = h.operador?.trim() || 'Bot - Sin asignar';
    const dniCliente = h.dniCliente?.trim() || '';
    const scorePct =
      typeof h.scorePercentage === 'number'
        ? Math.round(h.scorePercentage * 10) / 10
        : Math.round((typeof h.overallScore === 'number' ? h.overallScore : 0) * 1000) / 10;
    const key = buildDedupeKey(operador, date, dniCliente);

    const pec = scorePct < 65;
    const baseMetricsPct = Math.round(Math.min(100, Math.max(0, scorePct)));
    recordMap.set(key, {
      key,
      date,
      monthKey: extractMonthKey(date),
      operador,
      dniCliente,
      canal: h.canal || 'WhatsApp IN',
      scorePct,
      hasPec: pec,
      tuvoCritico: pec ? 'Sí' : 'No',
      figuraEnSistemas: 'Sí',
      riesgoChurn: scorePct < 80 ? 'Alto' : 'Bajo',
      clientePerdido: false,
      passed: scorePct >= TARGET_SCORE,
      metrics: {
        slaOk: scorePct >= 80,
        errorNoCriticoRate: baseMetricsPct,
        profesionalismoRate: Math.min(100, baseMetricsPct + 5),
        procesosProductoRate: baseMetricsPct,
        sistemasRate: 100
      }
    });
  }

  // 2. Load full stored audits (authoritative when overlapping by operator+date+dni)
  const storedAudits = loadStoredAudits();
  for (const s of storedAudits) {
    const date = s.fechaConversacion || new Date().toISOString().split('T')[0];
    const operador = s.operadorAuditado?.trim() || 'Bot - Sin asignar';
    const dniCliente = s.dniCliente?.trim() || '';
    const scorePct = Math.round((typeof s.overallScore === 'number' ? s.overallScore : 0) * 1000) / 10;
    const pec = hasCriticalError(s.errorCritico);
    const tuvoCritico: YesNoStatus = s.tuvoCritico || (pec ? 'Sí' : 'No');
    const figuraEnSistemas: YesNoStatus = s.figuraEnSistemas || 'Sí';
    const riesgoChurn: ChurnRiskLevel = s.riesgoChurn || (pec ? 'Alto' : 'Bajo');
    const clientePerdido = Boolean(s.clientePerdido) || riesgoChurn === 'Baja Confirmada';
    const key = buildDedupeKey(operador, date, dniCliente);

    recordMap.set(key, {
      key,
      date,
      monthKey: extractMonthKey(date),
      operador,
      dniCliente,
      canal: s.canalAuditado || 'WhatsApp IN',
      scorePct,
      hasPec: pec || tuvoCritico === 'Sí',
      tuvoCritico,
      figuraEnSistemas,
      riesgoChurn,
      clientePerdido,
      passed: !pec && tuvoCritico !== 'Sí' && scorePct >= TARGET_SCORE,
      metrics: resolveAuditMetrics(s)
    });
  }

  // 3. Include live currentAudit if active
  if (currentAudit) {
    const date = currentAudit.fechaConversacion || new Date().toISOString().split('T')[0];
    const operador = currentAudit.operadorAuditado?.trim() || 'Bot - Sin asignar';
    const dniCliente = currentAudit.dniCliente?.trim() || '';
    const scorePct = Math.round((typeof currentAudit.overallScore === 'number' ? currentAudit.overallScore : 0) * 1000) / 10;
    const pec = hasCriticalError(currentAudit.errorCritico);
    const tuvoCritico: YesNoStatus = currentAudit.tuvoCritico || (pec ? 'Sí' : 'No');
    const figuraEnSistemas: YesNoStatus = currentAudit.figuraEnSistemas || 'Sí';
    const riesgoChurn: ChurnRiskLevel = currentAudit.riesgoChurn || 'Bajo';
    const clientePerdido = Boolean(currentAudit.clientePerdido) || riesgoChurn === 'Baja Confirmada';
    const key = buildDedupeKey(operador, date, dniCliente);

    recordMap.set(key, {
      key,
      date,
      monthKey: extractMonthKey(date),
      operador,
      dniCliente,
      canal: currentAudit.canalAuditado || 'WhatsApp IN',
      scorePct,
      hasPec: pec || tuvoCritico === 'Sí',
      tuvoCritico,
      figuraEnSistemas,
      riesgoChurn,
      clientePerdido,
      passed: !pec && tuvoCritico !== 'Sí' && scorePct >= TARGET_SCORE,
      metrics: computeMetricsSummary(currentAudit)
    });
  }

  return Array.from(recordMap.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getAvailableAuditMonths(currentAudit?: ChatAudit | null): string[] {
  const all = loadUnifiedRecords(currentAudit);
  return Array.from(new Set<string>(all.map((r) => r.monthKey))).sort((a, b) =>
    a.localeCompare(b)
  );
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function aggregateQualityMetrics(items: NormalizedAuditRecord[]): QualityMetricsAggregate {
  if (items.length === 0) {
    return {
      slaRate: 0,
      errorNoCriticoRate: 0,
      profesionalismoRate: 0,
      procesosProductoRate: 0,
      sistemasRate: 0
    };
  }
  const n = items.length;
  const slaOkCount = items.filter((i) => i.metrics.slaOk).length;
  return {
    slaRate: round1((slaOkCount / n) * 100),
    errorNoCriticoRate: round1(items.reduce((acc, i) => acc + i.metrics.errorNoCriticoRate, 0) / n),
    profesionalismoRate: round1(items.reduce((acc, i) => acc + i.metrics.profesionalismoRate, 0) / n),
    procesosProductoRate: round1(items.reduce((acc, i) => acc + i.metrics.procesosProductoRate, 0) / n),
    sistemasRate: round1(items.reduce((acc, i) => acc + i.metrics.sistemasRate, 0) / n)
  };
}

export const ExecutiveMonthlyReport: React.FC<ExecutiveMonthlyReportProps> = ({
  currentAudit,
  refreshTrigger,
  fromMonth = '',
  toMonth = '',
  onRangeChange
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CUMPLIDO' | 'BAJO'>('ALL');
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [csvExported, setCsvExported] = useState<boolean>(false);
  const [lastCsvExport, setLastCsvExport] = useState<{
    filename: string;
    blobUrl: string;
    period: string;
    rowCount: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (lastCsvExport?.blobUrl) {
        URL.revokeObjectURL(lastCsvExport.blobUrl);
      }
    };
  }, [lastCsvExport]);

  const allRecords = useMemo(() => {
    void refreshTrigger;
    return loadUnifiedRecords(currentAudit);
  }, [currentAudit, refreshTrigger]);

  const records = useMemo(() => {
    return allRecords.filter((r) => {
      if (fromMonth && r.monthKey < fromMonth) return false;
      if (toMonth && r.monthKey > toMonth) return false;
      return true;
    });
  }, [allRecords, fromMonth, toMonth]);

  // Chronological monthly aggregates
  const monthlySeries = useMemo<MonthlyAggregate[]>(() => {
    const churnOverrides = loadMonthlyChurnOverrides();
    const byMonth = new Map<string, NormalizedAuditRecord[]>();
    for (const r of records) {
      const list = byMonth.get(r.monthKey) || [];
      list.push(r);
      byMonth.set(r.monthKey, list);
    }

    const sortedKeys = Array.from(byMonth.keys()).sort((a, b) => a.localeCompare(b));
    const result: MonthlyAggregate[] = [];

    sortedKeys.forEach((monthKey, idx) => {
      const items = byMonth.get(monthKey) || [];
      const totalAudits = items.length;
      const sumPct = items.reduce((acc, item) => acc + item.scorePct, 0);
      const avgScorePct = totalAudits > 0 ? round1(sumPct / totalAudits) : 0;
      const passedCount = items.filter((i) => i.passed).length;
      const pecCount = items.filter((i) => i.hasPec).length;
      const uniqueOperators = new Set(items.map((i) => i.operador)).size;

      const override = churnOverrides[monthKey];
      const clientesMes = override ? override.clientesEnElMes : totalAudits;
      const clientesPerdidosMes = override
        ? override.clientesPerdidosMes
        : items.filter((i) => i.clientePerdido || i.riesgoChurn === 'Baja Confirmada').length;
      const churnRatePct = clientesMes > 0 ? round1((clientesPerdidosMes / clientesMes) * 100) : 0;
      const highRiskCount = items.filter(
        (i) => i.riesgoChurn === 'Alto' || i.riesgoChurn === 'Baja Confirmada'
      ).length;
      const noCriticalInSystemsCount = items.filter(
        (i) => i.tuvoCritico === 'No' && i.figuraEnSistemas === 'Sí'
      ).length;

      const prevAvg = idx > 0 ? result[idx - 1].avgScorePct : null;
      const labels = formatMonthLabels(monthKey);
      const qMetrics = aggregateQualityMetrics(items);

      result.push({
        monthKey,
        shortLabel: labels.shortLabel,
        fullLabel: labels.fullLabel,
        avgScorePct,
        totalAudits,
        uniqueOperators,
        passedCount,
        passRate: totalAudits > 0 ? Math.round((passedCount / totalAudits) * 100) : 0,
        pecCount,
        clientesMes,
        clientesPerdidosMes,
        churnRatePct,
        highRiskCount,
        noCriticalInSystemsCount,
        deltaVsTarget: round1(avgScorePct - TARGET_SCORE),
        deltaMoM: prevAvg !== null ? round1(avgScorePct - prevAvg) : null,
        ...qMetrics
      });
    });

    return result;
  }, [records]);

  const effectiveSelectedMonth = useMemo(() => {
    if (selectedMonth === 'ALL') return 'ALL';
    return monthlySeries.some((m) => m.monthKey === selectedMonth) ? selectedMonth : 'ALL';
  }, [selectedMonth, monthlySeries]);

  const activeRecords = useMemo(() => {
    if (effectiveSelectedMonth === 'ALL') return records;
    return records.filter((r) => r.monthKey === effectiveSelectedMonth);
  }, [records, effectiveSelectedMonth]);

  // Executive KPIs for the active selection
  const executiveKpis = useMemo(() => {
    const totalAudits = activeRecords.length;
    const uniqueOperators = new Set(activeRecords.map((r) => r.operador)).size;
    const avgScorePct =
      totalAudits > 0
        ? round1(activeRecords.reduce((acc, r) => acc + r.scorePct, 0) / totalAudits)
        : 0;
    const passedCount = activeRecords.filter((r) => r.passed).length;
    const passRate = totalAudits > 0 ? Math.round((passedCount / totalAudits) * 100) : 0;
    const pecCount = activeRecords.filter((r) => r.hasPec).length;
    const deltaVsTarget = round1(avgScorePct - TARGET_SCORE);

    const activeMonths =
      effectiveSelectedMonth === 'ALL'
        ? monthlySeries
        : monthlySeries.filter((m) => m.monthKey === effectiveSelectedMonth);
    const clientesMes = activeMonths.reduce((acc, m) => acc + m.clientesMes, 0);
    const clientesPerdidosMes = activeMonths.reduce((acc, m) => acc + m.clientesPerdidosMes, 0);
    const churnRatePct = clientesMes > 0 ? round1((clientesPerdidosMes / clientesMes) * 100) : 0;
    const highRiskCount = activeRecords.filter(
      (r) => r.riesgoChurn === 'Alto' || r.riesgoChurn === 'Baja Confirmada'
    ).length;
    const noCriticalInSystemsCount = activeRecords.filter(
      (r) => r.tuvoCritico === 'No' && r.figuraEnSistemas === 'Sí'
    ).length;

    let deltaMoM: number | null = null;
    let momReferenceLabel = '';

    if (effectiveSelectedMonth !== 'ALL') {
      const idx = monthlySeries.findIndex((m) => m.monthKey === effectiveSelectedMonth);
      if (idx > 0) {
        deltaMoM = monthlySeries[idx].deltaMoM;
        momReferenceLabel = `vs ${monthlySeries[idx - 1].shortLabel}`;
      }
    } else if (monthlySeries.length >= 2) {
      const latest = monthlySeries[monthlySeries.length - 1];
      const prev = monthlySeries[monthlySeries.length - 2];
      deltaMoM = latest.deltaMoM;
      momReferenceLabel = `${latest.shortLabel} vs ${prev.shortLabel}`;
    }

    const qMetrics = aggregateQualityMetrics(activeRecords);

    return {
      totalAudits,
      uniqueOperators,
      avgScorePct,
      passedCount,
      passRate,
      pecCount,
      clientesMes,
      clientesPerdidosMes,
      churnRatePct,
      highRiskCount,
      noCriticalInSystemsCount,
      deltaVsTarget,
      deltaMoM,
      momReferenceLabel,
      ...qMetrics
    };
  }, [activeRecords, effectiveSelectedMonth, monthlySeries]);

  // Operator-by-month matrix
  const operatorRows = useMemo<OperatorMonthlyRow[]>(() => {
    const allOperators = Array.from(new Set<string>(records.map((r) => r.operador))).sort((a, b) =>
      a.localeCompare(b, 'es')
    );

    const rows: OperatorMonthlyRow[] = [];

    for (const operador of allOperators) {
      const opRecords = records.filter((r) => r.operador === operador);
      const byMonth: OperatorMonthlyRow['byMonth'] = {};

      for (const m of monthlySeries) {
        const monthItems = opRecords.filter((r) => r.monthKey === m.monthKey);
        if (monthItems.length > 0) {
          const avg = round1(monthItems.reduce((acc, item) => acc + item.scorePct, 0) / monthItems.length);
          byMonth[m.monthKey] = {
            avgPct: avg,
            count: monthItems.length,
            pecCount: monthItems.filter((item) => item.hasPec).length
          };
        }
      }

      const scopedItems =
        effectiveSelectedMonth === 'ALL'
          ? opRecords
          : opRecords.filter((r) => r.monthKey === effectiveSelectedMonth);

      if (scopedItems.length === 0) continue;

      const activeAvgPct = round1(
        scopedItems.reduce((acc, item) => acc + item.scorePct, 0) / scopedItems.length
      );
      const activeCount = scopedItems.length;
      const activePecCount = scopedItems.filter((item) => item.hasPec).length;
      const activePassedCount = scopedItems.filter((item) => item.passed).length;
      const activePassRate = Math.round((activePassedCount / activeCount) * 100);
      const activeLostClients = scopedItems.filter(
        (item) => item.clientePerdido || item.riesgoChurn === 'Baja Confirmada'
      ).length;
      const activeChurnPct = activeCount > 0 ? round1((activeLostClients / activeCount) * 100) : 0;
      const activeHighRiskCount = scopedItems.filter(
        (item) => item.riesgoChurn === 'Alto' || item.riesgoChurn === 'Baja Confirmada'
      ).length;
      const deltaVsTarget = round1(activeAvgPct - TARGET_SCORE);

      const status: OperatorMonthlyRow['status'] =
        activeAvgPct >= TARGET_SCORE && activePecCount === 0
          ? 'CUMPLIDO'
          : activeAvgPct >= 75
            ? 'SEGUIMIENTO'
            : 'BAJO_OBJETIVO';

      const qMetrics = aggregateQualityMetrics(scopedItems);

      rows.push({
        operador,
        byMonth,
        activeAvgPct,
        activeCount,
        activePecCount,
        activePassedCount,
        activePassRate,
        activeLostClients,
        activeChurnPct,
        activeHighRiskCount,
        deltaVsTarget,
        status,
        ...qMetrics
      });
    }

    return rows.sort((a, b) => b.activeAvgPct - a.activeAvgPct || b.activeCount - a.activeCount);
  }, [records, monthlySeries, effectiveSelectedMonth]);

  const filteredOperatorRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return operatorRows.filter((row) => {
      if (q && !row.operador.toLowerCase().includes(q)) return false;
      if (statusFilter === 'CUMPLIDO' && row.activeAvgPct < TARGET_SCORE) return false;
      if (statusFilter === 'BAJO' && row.activeAvgPct >= TARGET_SCORE) return false;
      return true;
    });
  }, [operatorRows, searchQuery, statusFilter]);

  const periodLabel = useMemo(() => {
    if (effectiveSelectedMonth !== 'ALL') {
      return (
        monthlySeries.find((m) => m.monthKey === effectiveSelectedMonth)?.fullLabel ||
        effectiveSelectedMonth
      );
    }
    if (fromMonth || toMonth) {
      if (fromMonth && toMonth) {
        if (fromMonth === toMonth) return formatMonthLabels(fromMonth).fullLabel;
        return `${formatMonthLabels(fromMonth).shortLabel} – ${formatMonthLabels(toMonth).shortLabel}`;
      }
      if (fromMonth) return `Desde ${formatMonthLabels(fromMonth).fullLabel}`;
      return `Hasta ${formatMonthLabels(toMonth).fullLabel}`;
    }
    if (monthlySeries.length === 0) return 'Sin registros';
    if (monthlySeries.length === 1) return monthlySeries[0].fullLabel;
    return `${monthlySeries[0].shortLabel} – ${monthlySeries[monthlySeries.length - 1].shortLabel}`;
  }, [effectiveSelectedMonth, monthlySeries, fromMonth, toMonth]);

  const handleCopySummary = async () => {
    const lines: string[] = [
      `REPORTE EJECUTIVO MENSUAL DE CALIDAD BO (${periodLabel})`,
      `Promedio Global: ${executiveKpis.avgScorePct.toFixed(1)}% (${executiveKpis.deltaVsTarget >= 0 ? '+' : ''}${executiveKpis.deltaVsTarget.toFixed(1)} pts vs Meta ${TARGET_SCORE}%)`,
      `Tasa de Aprobación: ${executiveKpis.passRate}% (${executiveKpis.passedCount}/${executiveKpis.totalAudits} chats · ${executiveKpis.pecCount} PEC)`,
      `Cartera y Churn Mensual: ${executiveKpis.totalClientsMonth} clientes en el mes · ${executiveKpis.lostClientsMonth} perdidos · ${executiveKpis.churnRatePct.toFixed(1)}% churn en auditoría (${executiveKpis.highRiskCount} riesgo alto/baja)`,
      `Control Crítico en Sistemas: ${executiveKpis.pecCount} Sí / ${executiveKpis.noCriticoEnSistemasCount} No (registrados en sistemas)`,
      `Operadores Evaluados: ${executiveKpis.uniqueOperators}`,
      '',
      'EVOLUCIÓN MENSUAL:',
      ...monthlySeries.map(
        (m) =>
          `- ${m.fullLabel}: ${m.avgScorePct.toFixed(1)}% (${m.totalAudits} chats, ${m.uniqueOperators} operadores, ${m.passRate}% aprobación, ${m.clientsInMonth} clientes, ${m.lostClientsInMonth} perdidos, ${m.churnRatePct.toFixed(1)}% churn)`
      ),
      '',
      'PROMEDIO POR OPERADOR:',
      ...operatorRows.map(
        (row) =>
          `- ${row.operador}: ${row.activeAvgPct.toFixed(1)}% (${row.activeCount} chats, ${row.activePecCount} PEC, ${row.activeLostClients} perdidos / ${row.activeChurnPct.toFixed(1)}% churn, brecha ${row.deltaVsTarget >= 0 ? '+' : ''}${row.deltaVsTarget.toFixed(1)} pts)`
      )
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch (err) {
      console.error('No se pudo copiar al portapapeles:', err);
    }
  };

  const handleExportCsv = () => {
    if (records.length === 0) return;

    const escapeCsv = (val: string | number) => {
      const str = String(val);
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    };

    const toCsvLine = (cells: (string | number)[]) => cells.map(escapeCsv).join(',');

    const activeFromLabel = fromMonth
      ? formatMonthLabels(fromMonth).fullLabel
      : monthlySeries[0]?.fullLabel || 'Inicio del histórico';
    const activeToLabel = toMonth
      ? formatMonthLabels(toMonth).fullLabel
      : monthlySeries[monthlySeries.length - 1]?.fullLabel || 'Fin del histórico';
    const statusFilterLabel =
      statusFilter === 'ALL'
        ? 'Todos'
        : statusFilter === 'CUMPLIDO'
          ? 'Cumple >=85%'
          : 'Bajo meta (<85%)';

    const generatedAt = new Date().toLocaleString('es-AR');

    const metadataSection: (string | number)[][] = [
      ['REPORTE EJECUTIVO MENSUAL DE CALIDAD BO'],
      ['Fecha de exportación', generatedAt],
      ['Período activo', periodLabel],
      ['Filtro Desde (Mes / Año)', fromMonth ? `${activeFromLabel} (${fromMonth})` : `Sin límite (${activeFromLabel})`],
      ['Filtro Hasta (Mes / Año)', toMonth ? `${activeToLabel} (${toMonth})` : `Sin límite (${activeToLabel})`],
      ['Filtro de cumplimiento', statusFilterLabel],
      ['Búsqueda de operador', searchQuery.trim() || 'Ninguna'],
      []
    ];

    const kpiSection: (string | number)[][] = [
      ['RESUMEN EJECUTIVO DE MÉTRICAS DE CALIDAD'],
      ['Indicador', 'Valor', 'Referencia / Detalle'],
      [
        'Promedio Mensual Global (%)',
        executiveKpis.avgScorePct.toFixed(1),
        `${executiveKpis.deltaVsTarget >= 0 ? '+' : ''}${executiveKpis.deltaVsTarget.toFixed(1)} pts vs Meta ${TARGET_SCORE}%`
      ],
      [
        'Variación Intermensual (pts)',
        executiveKpis.deltaMoM === null
          ? 'N/A'
          : `${executiveKpis.deltaMoM >= 0 ? '+' : ''}${executiveKpis.deltaMoM.toFixed(1)}`,
        executiveKpis.momReferenceLabel || 'Sin período previo comparable'
      ],
      [
        'Tasa de Aprobación (%)',
        executiveKpis.passRate,
        `${executiveKpis.passedCount} de ${executiveKpis.totalAudits} chats aprobados sin PEC (>=${TARGET_SCORE}%)`
      ],
      ['Chats Auditados', executiveKpis.totalAudits, `${executiveKpis.uniqueOperators} operadores evaluados`],
      ['Errores Críticos (PEC - Sí)', executiveKpis.pecCount, 'Auditorías con al menos un PEC'],
      ['Sin Crítico (No) en Sistemas', executiveKpis.noCriticalInSystemsCount, 'Auditorías sin PEC registradas en sistemas'],
      ['Clientes en el Mes', executiveKpis.clientesMes, `Período ${periodLabel}`],
      ['Clientes Perdidos en el Mes', executiveKpis.clientesPerdidosMes, `${executiveKpis.highRiskCount} casos con riesgo Alto / Baja Confirmada`],
      ['% de Churn en la Auditoría', `${executiveKpis.churnRatePct.toFixed(1)}%`, `${executiveKpis.clientesPerdidosMes} de ${executiveKpis.clientesMes} clientes`],
      ['Cumplimiento SLA (%)', executiveKpis.slaRate.toFixed(1), 'Tiempos de respuesta y cierre'],
      ['Precisión Error No Crítico (%)', executiveKpis.errorNoCriticoRate.toFixed(1), 'Saludo, resumen, despedida y SLA'],
      ['Profesionalismo (%)', executiveKpis.profesionalismoRate.toFixed(1), 'Cordialidad, ortografía y trato'],
      ['Procesos y Producto (%)', executiveKpis.procesosProductoRate.toFixed(1), 'Retención, plazos y tarifas'],
      ['Conocimiento de Sistemas (%)', executiveKpis.sistemasRate.toFixed(1), 'CRM, Webcall, WhatsApp e Intranet'],
      []
    ];

    const monthlySection: (string | number)[][] = [
      ['PROMEDIOS MENSUALES CONSOLIDADOS'],
      [
        'Mes',
        'Período (YYYY-MM)',
        'Promedio Mensual (%)',
        'Variación MoM (pts)',
        'Brecha vs Meta 85% (pts)',
        'Chats Auditados',
        'Operadores Evaluados',
        'Tasa Aprobación (%)',
        'Errores Críticos (PEC)',
        'Clientes en el Mes',
        'Clientes Perdidos en el Mes',
        '% Churn Auditoría',
        'Riesgo Churn Alto / Baja',
        'Cumplimiento SLA (%)',
        'Error No Crítico (%)',
        'Profesionalismo (%)',
        'Procesos y Producto (%)',
        'Sistemas (%)'
      ],
      ...monthlySeries.map((m) => [
        m.fullLabel,
        m.monthKey,
        m.avgScorePct.toFixed(1),
        m.deltaMoM === null ? 'N/A' : `${m.deltaMoM >= 0 ? '+' : ''}${m.deltaMoM.toFixed(1)}`,
        `${m.deltaVsTarget >= 0 ? '+' : ''}${m.deltaVsTarget.toFixed(1)}`,
        m.totalAudits,
        m.uniqueOperators,
        m.passRate,
        m.pecCount,
        m.clientesMes,
        m.clientesPerdidosMes,
        `${m.churnRatePct.toFixed(1)}%`,
        m.highRiskCount,
        m.slaRate.toFixed(1),
        m.errorNoCriticoRate.toFixed(1),
        m.profesionalismoRate.toFixed(1),
        m.procesosProductoRate.toFixed(1),
        m.sistemasRate.toFixed(1)
      ]),
      []
    ];

    const monthHeaders = monthlySeries.map((m) => `Promedio ${m.shortLabel} (%)`);
    const operatorHeaders = [
      'Operador',
      ...monthHeaders,
      `Promedio ${effectiveSelectedMonth === 'ALL' ? 'Período' : periodLabel} (%)`,
      'Tasa Aprobación (%)',
      'Chats Auditados',
      'Errores Críticos (PEC)',
      'Clientes Perdidos',
      '% Churn Auditoría',
      'Cumplimiento SLA (%)',
      'Error No Crítico (%)',
      'Profesionalismo (%)',
      'Procesos y Producto (%)',
      'Sistemas (%)',
      'Brecha vs Meta 85% (pts)',
      'Estado'
    ];

    const dataRows = filteredOperatorRows.map((row) => [
      row.operador,
      ...monthlySeries.map((m) =>
        row.byMonth[m.monthKey] ? row.byMonth[m.monthKey].avgPct.toFixed(1) : ''
      ),
      row.activeAvgPct.toFixed(1),
      row.activePassRate,
      row.activeCount,
      row.activePecCount,
      row.activeLostClients,
      `${row.activeChurnPct.toFixed(1)}%`,
      row.slaRate.toFixed(1),
      row.errorNoCriticoRate.toFixed(1),
      row.profesionalismoRate.toFixed(1),
      row.procesosProductoRate.toFixed(1),
      row.sistemasRate.toFixed(1),
      `${row.deltaVsTarget >= 0 ? '+' : ''}${row.deltaVsTarget.toFixed(1)}`,
      row.status === 'CUMPLIDO'
        ? 'Objetivo cumplido'
        : row.status === 'SEGUIMIENTO'
          ? 'En seguimiento'
          : 'Bajo objetivo'
    ]);

    const footerRow = [
      'PROMEDIO MENSUAL DEL EQUIPO',
      ...monthlySeries.map((m) => m.avgScorePct.toFixed(1)),
      executiveKpis.avgScorePct.toFixed(1),
      executiveKpis.passRate,
      executiveKpis.totalAudits,
      executiveKpis.pecCount,
      executiveKpis.clientesPerdidosMes,
      `${executiveKpis.churnRatePct.toFixed(1)}%`,
      executiveKpis.slaRate.toFixed(1),
      executiveKpis.errorNoCriticoRate.toFixed(1),
      executiveKpis.profesionalismoRate.toFixed(1),
      executiveKpis.procesosProductoRate.toFixed(1),
      executiveKpis.sistemasRate.toFixed(1),
      `${executiveKpis.deltaVsTarget >= 0 ? '+' : ''}${executiveKpis.deltaVsTarget.toFixed(1)}`,
      executiveKpis.avgScorePct >= TARGET_SCORE ? 'Objetivo cumplido' : 'Bajo objetivo'
    ];

    const operatorSection: (string | number)[][] = [
      ['DESGLOSE MENSUAL Y MÉTRICAS DE CALIDAD POR OPERADOR'],
      operatorHeaders,
      ...dataRows,
      footerRow
    ];

    const csvContent =
      '\uFEFF' +
      [...metadataSection, ...kpiSection, ...monthlySection, ...operatorSection]
        .map(toCsvLine)
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

    let fileSuffix = 'historico_completo';
    if (effectiveSelectedMonth !== 'ALL') {
      fileSuffix = effectiveSelectedMonth;
    } else if (fromMonth && toMonth) {
      fileSuffix = fromMonth === toMonth ? fromMonth : `${fromMonth}_a_${toMonth}`;
    } else if (fromMonth) {
      fileSuffix = `desde_${fromMonth}`;
    } else if (toMonth) {
      fileSuffix = `hasta_${toMonth}`;
    }

    const filename = `reporte_ejecutivo_calidad_${fileSuffix}.csv`;

    if (lastCsvExport?.blobUrl) {
      URL.revokeObjectURL(lastCsvExport.blobUrl);
    }

    const blobUrl = downloadBlob(blob, filename, { keepUrlAlive: true });
    setLastCsvExport({
      filename,
      blobUrl,
      period: periodLabel,
      rowCount: filteredOperatorRows.length
    });
    setCsvExported(true);
    setTimeout(() => setCsvExported(false), 2500);
  };

  const MonthlyTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const data: MonthlyAggregate = payload[0].payload;
    return (
      <div className="bg-slate-900 text-white p-3.5 rounded-xl border border-slate-700 text-xs space-y-1.5 z-50">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1.5">
          <span className="font-semibold text-white">{data.fullLabel}</span>
          <span className="font-mono tabular-nums text-[11px] text-slate-400">
            {data.uniqueOperators} operadores
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Promedio mensual:</span>
          <span
            className={`font-mono tabular-nums font-bold text-sm ${
              data.avgScorePct >= TARGET_SCORE
                ? 'text-emerald-400'
                : data.avgScorePct >= 75
                  ? 'text-amber-400'
                  : 'text-rose-400'
            }`}
          >
            {data.avgScorePct.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-300">
          <span>Chats auditados:</span>
          <span className="font-mono tabular-nums text-white">{data.totalAudits}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-300">
          <span>Aprobación (≥85%):</span>
          <span className="font-mono tabular-nums text-white">
            {data.passRate}% ({data.passedCount}/{data.totalAudits})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-300">
          <span>Errores críticos (PEC):</span>
          <span className="font-mono tabular-nums text-white">{data.pecCount}</span>
        </div>
      </div>
    );
  };

  const getScoreTextColor = (pct: number) => {
    if (pct >= TARGET_SCORE) return 'text-emerald-700';
    if (pct >= 75) return 'text-amber-700';
    return 'text-rose-700';
  };

  const getBarColor = (pct: number, isSelected: boolean) => {
    if (isSelected) return '#1E40AF';
    if (pct >= TARGET_SCORE) return '#16A34A';
    if (pct >= 75) return '#D97706';
    return '#DC2626';
  };

  return (
    <section
      aria-labelledby="executive-monthly-report-heading"
      className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl p-6 space-y-6"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Reporte Ejecutivo</span>
            <span aria-hidden="true">·</span>
            <span>{periodLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Meta {TARGET_SCORE}%</span>
          </div>
          <h2
            id="executive-monthly-report-heading"
            className="text-xl font-bold text-slate-900 tracking-tight text-balance"
          >
            Promedio de Calidad Mensual de Operadores Auditados
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!onRangeChange && (
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="Filtrar por mes"
                value={effectiveSelectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent font-medium text-slate-800 outline-none cursor-pointer"
              >
                <option value="ALL">Todos los meses ({monthlySeries.length})</option>
                {[...monthlySeries].reverse().map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.fullLabel} ({m.totalAudits} chats)
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopySummary}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Resumen Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500" />
                <span>Copiar Resumen</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={records.length === 0}
            title={
              records.length === 0
                ? 'No hay auditorías en el rango seleccionado para exportar'
                : `Exportar Reporte Ejecutivo a CSV (${periodLabel})`
            }
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              records.length === 0
                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                : csvExported
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                  : 'bg-brand-blue hover:bg-blue-700 text-white cursor-pointer'
            }`}
          >
            {csvExported ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>CSV Exportado</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Reporte CSV</span>
              </>
            )}
          </button>
        </div>
      </div>

      {lastCsvExport && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 min-w-0">
            <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="font-medium text-slate-900 truncate">{lastCsvExport.filename}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-500">Período: {lastCsvExport.period}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-500">
              {lastCsvExport.rowCount} operadores
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href={lastCsvExport.blobUrl}
              download={lastCsvExport.filename}
              className="font-semibold text-brand-blue hover:underline whitespace-nowrap"
            >
              Descargar nuevamente
            </a>
            <button
              type="button"
              onClick={() => setLastCsvExport(null)}
              aria-label="Cerrar aviso de exportación CSV"
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Hairline-divided 4-column Executive KPI Strip (single elevation, no nested boxes) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-4 lg:gap-y-0 border-y border-slate-200 py-4 lg:divide-x lg:divide-slate-200">
        <div className="pr-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Promedio Mensual Global</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${getScoreTextColor(
              executiveKpis.avgScorePct
            )}`}
          >
            {executiveKpis.avgScorePct.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {executiveKpis.deltaVsTarget >= 0 ? '+' : ''}
            {executiveKpis.deltaVsTarget.toFixed(1)} pts vs meta {TARGET_SCORE}%
          </div>
        </div>

        <div className="lg:px-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Variación Intermensual</div>
          <div className="flex items-center gap-1.5">
            {executiveKpis.deltaMoM === null ? (
              <Minus className="w-4 h-4 text-slate-400 shrink-0" />
            ) : executiveKpis.deltaMoM >= 0 ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                executiveKpis.deltaMoM === null
                  ? 'text-slate-400'
                  : executiveKpis.deltaMoM >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
              }`}
            >
              {executiveKpis.deltaMoM === null
                ? '—'
                : `${executiveKpis.deltaMoM >= 0 ? '+' : ''}${executiveKpis.deltaMoM.toFixed(1)} pts`}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            {executiveKpis.momReferenceLabel || 'Sin período previo comparable'}
          </div>
        </div>

        <div className="pr-4 lg:px-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Tasa de Aprobación</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {executiveKpis.passRate}%
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {executiveKpis.passedCount} de {executiveKpis.totalAudits} chats sin PEC (≥85%)
          </div>
        </div>

        <div className="lg:pl-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Cobertura Auditada</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {executiveKpis.uniqueOperators}{' '}
            <span className="text-sm font-sans font-medium text-slate-500">operadores</span>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {executiveKpis.totalAudits} chats · {executiveKpis.pecCount} PEC Sí / {executiveKpis.noCriticalInSystemsCount} No (Sist)
          </div>
        </div>
      </div>

      {/* Hairline-divided 4-column Churn & Cartera Mensual Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-4 lg:gap-y-0 border-b border-slate-200 pb-4 lg:divide-x lg:divide-slate-200">
        <div className="pr-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Clientes en el Mes</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {executiveKpis.clientesMes}
          </div>
          <div className="text-xs text-slate-500">Base mensual de clientes</div>
        </div>

        <div className="lg:px-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Clientes Perdidos en el Mes</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-700">
            {executiveKpis.clientesPerdidosMes}
          </div>
          <div className="text-xs text-slate-500">Bajas confirmadas / no retenidos</div>
        </div>

        <div className="pr-4 lg:px-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">% de Churn en Auditoría</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              executiveKpis.churnRatePct >= 20
                ? 'text-rose-700'
                : executiveKpis.churnRatePct >= 10
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {executiveKpis.churnRatePct.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {executiveKpis.clientesPerdidosMes} de {executiveKpis.clientesMes} clientes
          </div>
        </div>

        <div className="lg:pl-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Riesgo Churn Alto / Baja</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-700">
            {executiveKpis.highRiskCount}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {executiveKpis.pecCount} Crítico Sí · {executiveKpis.noCriticalInSystemsCount} Crítico No (Sist)
          </div>
        </div>
      </div>

      {/* Monthly Consolidated Bar Chart */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Evolución del Promedio Mensual del Equipo
          </h3>
          <p className="text-xs text-slate-500">
            Haz clic en una barra mensual para filtrar el desglose por operador
          </p>
        </div>

        <div className="w-full h-64 min-h-[250px] min-w-0 overflow-hidden">
          {monthlySeries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-500">
              <p className="text-sm">
                No hay auditorías registradas dentro del rango de fechas seleccionado.
              </p>
              {onRangeChange && (fromMonth || toMonth) && (
                <button
                  type="button"
                  onClick={() => onRangeChange('', '')}
                  className="text-xs font-semibold text-brand-blue hover:underline cursor-pointer"
                >
                  Ver todo el histórico
                </button>
              )}
            </div>
          ) : (
            <ResponsiveContainer
              width="100%"
              height={256}
              minWidth={0}
              initialDimension={{ width: 640, height: 256 }}
            >
              <BarChart
                data={monthlySeries}
                margin={{ top: 18, right: 20, left: -12, bottom: 4 }}
                barCategoryGap="28%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fontSize: 12, fill: '#475569', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 85, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#64748b', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <Tooltip content={<MonthlyTooltip />} cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }} />
                <ReferenceLine
                  y={TARGET_SCORE}
                  stroke="#16A34A"
                  strokeDasharray="5 5"
                  strokeWidth={2}
                  label={{
                    value: `Meta ${TARGET_SCORE}%`,
                    fill: '#15803d',
                    position: 'insideTopRight',
                    fontSize: 11,
                    fontWeight: 600
                  }}
                />
                <Bar
                  dataKey="avgScorePct"
                  name="Promedio Mensual"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={68}
                  className="cursor-pointer"
                  onClick={(entry: any) => {
                    const clickedKey = entry?.monthKey;
                    if (!clickedKey) return;
                    if (onRangeChange) {
                      if (fromMonth === clickedKey && toMonth === clickedKey) {
                        onRangeChange('', '');
                      } else {
                        onRangeChange(clickedKey, clickedKey);
                      }
                    } else {
                      setSelectedMonth((prev) => (prev === clickedKey ? 'ALL' : clickedKey));
                    }
                  }}
                >
                  {monthlySeries.map((entry) => (
                    <Cell
                      key={entry.monthKey}
                      fill={getBarColor(
                        entry.avgScorePct,
                        onRangeChange
                          ? fromMonth === entry.monthKey && toMonth === entry.monthKey
                          : effectiveSelectedMonth === entry.monthKey
                      )}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Operator Monthly Breakdown Table */}
      <div className="space-y-4 pt-2 border-t border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Desglose Mensual por Operador Auditado
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Promedio individual por mes, volumen de auditorías, PEC y brecha frente a la meta operativa del {TARGET_SCORE}%.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar operador..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 outline-none focus:bg-white focus:border-brand-blue w-48"
              />
            </div>

            <div
              role="group"
              aria-label="Filtrar por cumplimiento"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('CUMPLIDO')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === 'CUMPLIDO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cumple ≥85%
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('BAJO')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === 'BAJO'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bajo meta
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-slate-200">
          {filteredOperatorRows.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-600">
                No hay operadores que coincidan con el período o filtro aplicado.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('ALL');
                  setSelectedMonth('ALL');
                  if (onRangeChange && (fromMonth || toMonth)) {
                    onRangeChange('', '');
                  }
                }}
                className="text-xs font-semibold text-brand-blue hover:underline cursor-pointer"
              >
                Restablecer filtros
              </button>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 pr-4">Operador</th>
                  {monthlySeries.map((m) => (
                    <th
                      key={m.monthKey}
                      className={`py-3 px-3 text-right whitespace-nowrap ${
                        effectiveSelectedMonth === m.monthKey ? 'text-brand-blue' : ''
                      }`}
                    >
                      {m.shortLabel}
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    {effectiveSelectedMonth === 'ALL' ? 'Promedio General' : 'Promedio Mes'}
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Brecha vs 85%</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Chats / PEC</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Perdidos / % Churn</th>
                  <th className="py-3 pl-3 text-right whitespace-nowrap">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredOperatorRows.map((row) => (
                  <tr key={row.operador} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 pr-4 font-medium text-slate-900 max-w-[260px] truncate">
                      {row.operador}
                    </td>

                    {monthlySeries.map((m) => {
                      const cell = row.byMonth[m.monthKey];
                      const isColSelected = effectiveSelectedMonth === m.monthKey;
                      return (
                        <td
                          key={m.monthKey}
                          className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            isColSelected ? 'bg-slate-50/90' : ''
                          }`}
                        >
                          {cell ? (
                            <span className={getScoreTextColor(cell.avgPct)}>
                              {cell.avgPct.toFixed(1)}%
                              <span className="text-[11px] text-slate-400 ml-1">({cell.count})</span>
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}

                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${getScoreTextColor(
                        row.activeAvgPct
                      )}`}
                    >
                      {row.activeAvgPct.toFixed(1)}%
                    </td>

                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        row.deltaVsTarget >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {row.deltaVsTarget >= 0 ? '+' : ''}
                      {row.deltaVsTarget.toFixed(1)} pts
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.activeCount}{' '}
                      <span className="text-slate-400">/</span>{' '}
                      <span className={row.activePecCount > 0 ? 'text-rose-700 font-semibold' : ''}>
                        {row.activePecCount} PEC
                      </span>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.activeLostClients}{' '}
                      <span className="text-slate-400">/</span>{' '}
                      <span
                        className={
                          row.activeChurnPct >= 20
                            ? 'text-rose-700 font-semibold'
                            : row.activeChurnPct > 0
                              ? 'text-amber-700 font-semibold'
                              : 'text-emerald-700'
                        }
                      >
                        {row.activeChurnPct.toFixed(1)}%
                      </span>
                    </td>

                    <td className="py-3 pl-3 text-right whitespace-nowrap font-medium">
                      {row.status === 'CUMPLIDO' ? (
                        <span className="text-emerald-700">Objetivo cumplido</span>
                      ) : row.status === 'SEGUIMIENTO' ? (
                        <span className="text-amber-700">En seguimiento</span>
                      ) : (
                        <span className="text-rose-700">Bajo objetivo</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-900">
                  <td className="py-3 pr-4">Promedio Mensual del Equipo</td>
                  {monthlySeries.map((m) => (
                    <td
                      key={m.monthKey}
                      className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${getScoreTextColor(
                        m.avgScorePct
                      )}`}
                    >
                      {m.avgScorePct.toFixed(1)}%
                      <span className="text-[11px] font-normal text-slate-500 ml-1">
                        ({m.totalAudits})
                      </span>
                    </td>
                  ))}
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${getScoreTextColor(
                      executiveKpis.avgScorePct
                    )}`}
                  >
                    {executiveKpis.avgScorePct.toFixed(1)}%
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      executiveKpis.deltaVsTarget >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {executiveKpis.deltaVsTarget >= 0 ? '+' : ''}
                    {executiveKpis.deltaVsTarget.toFixed(1)} pts
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {executiveKpis.totalAudits} / {executiveKpis.pecCount} PEC
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {executiveKpis.lostClientsMonth} / {executiveKpis.churnRatePct.toFixed(1)}%
                  </td>
                  <td className="py-3 pl-3 text-right whitespace-nowrap">
                    <span
                      className={
                        executiveKpis.avgScorePct >= TARGET_SCORE
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }
                    >
                      {executiveKpis.avgScorePct >= TARGET_SCORE
                        ? 'En objetivo'
                        : 'Requiere plan de acción'}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </section>
  );
};
