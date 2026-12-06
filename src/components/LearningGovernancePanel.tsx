import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, FlaskConical, History, Loader2, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/apiFetch';
import { CANALES_AUDITADOS } from '../constants/formOptions';
import { AUDIT_CRITERIA, criterionLabel } from '../utils/learningFeedback';
import { OUTCOME_LABELS } from '../learning/features';
import { LEARNING_STATUS_LABELS, type LearningEntry, type LearningStatus, type LearningVersion } from '../learning/types';
import type { LearningStats } from '../learning/stats';
import { ERROR_KIND_LABELS } from '../learning/stats';
import type { EvalMetrics, ReviewFlagMetrics } from '../learning/evalMetrics';
import type { CalibrationReport } from '../learning/calibration';
import type { HumanProfile } from '../learning/humanProfile';
import { QualitySheetImport } from './QualitySheetImport';

interface Props {
  canTrain: boolean;
}

interface Filters {
  canal: string;
  formulario: string;
  criterio: string;
  auditor: string;
  estado: string;
  from: string;
  to: string;
}

interface EvalRun {
  id: string;
  status: string;
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
  metrics: { original: EvalMetrics; conAprendizaje: EvalMetrics; revisionHumana?: ReviewFlagMetrics } | null;
  perCase: any[] | null;
  error: string | null;
}

const EMPTY_FILTERS: Filters = { canal: '', formulario: '', criterio: '', auditor: '', estado: '', from: '', to: '' };

const STATUS_CLASS: Record<LearningStatus, string> = {
  pendiente: 'bg-amber-50 border-amber-200 text-amber-900',
  aprobado: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  rechazado: 'bg-rose-50 border-rose-200 text-rose-800',
  observacion: 'bg-indigo-50 border-indigo-200 text-indigo-800',
  desactivado: 'bg-slate-100 border-slate-200 text-slate-600'
};

const fmt = (v: number | null | undefined, suffix = '%') => (typeof v === 'number' ? `${v.toFixed(1)}${suffix}` : '—');

async function getJson(url: string, init?: RequestInit) {
  const res = await apiFetch(url, init);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
  return data;
}

const postJson = (url: string, body: unknown, method = 'POST') =>
  getJson(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const LearningGovernancePanel: React.FC<Props> = ({ canTrain }) => {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [entries, setEntries] = useState<LearningEntry[]>([]);
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [calibration, setCalibration] = useState<CalibrationReport | null>(null);
  const [humanProfile, setHumanProfile] = useState<{ profile: HumanProfile; minAudits: number; enabled: boolean; priorAdjust: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [versions, setVersions] = useState<LearningVersion[]>([]);
  const [editing, setEditing] = useState<{ id: string; justificacion: string; auditorStatus: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [evalCases, setEvalCases] = useState(10);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(filters) as [string, string][]) if (v) p.set(k, v);
    return p.toString();
  }, [filters]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [e, s, r] = await Promise.all([
        getJson(`/api/learning/entries?${query}`),
        getJson(`/api/learning/stats?${query}`),
        getJson('/api/learning/eval/runs')
      ]);
      setEntries(e.entries || []);
      setStats(s.stats || null);
      setRuns(r.runs || []);
      // La calibración es informativa: si falla, el resto del panel igual se muestra.
      void getJson('/api/learning/calibration')
        .then((c) => setCalibration(c.calibration || null))
        .catch(() => setCalibration(null));
      void getJson('/api/learning/human-profile')
        .then((h) => setHumanProfile(h.profile ? h : null))
        .catch(() => setHumanProfile(null));
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar la base de aprendizajes.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  // Mientras haya una prueba corriendo, refrescar cada 10 s.
  useEffect(() => {
    if (!runs.some((r) => r.status === 'corriendo')) return;
    const t = window.setInterval(() => {
      void getJson('/api/learning/eval/runs').then((r) => setRuns(r.runs || [])).catch(() => null);
    }, 10000);
    return () => window.clearInterval(t);
  }, [runs]);

  const auditors = useMemo(() => Array.from(new Set(entries.map((e) => e.createdBy))).sort(), [entries]);
  const formularios = useMemo(() => Array.from(new Set(entries.map((e) => e.formulario))).sort(), [entries]);

  const act = async (fn: () => Promise<any>, ok: string, id?: string) => {
    setBusyId(id || 'global');
    setNotice(null);
    setError(null);
    try {
      await fn();
      setNotice(ok);
      await load();
      if (historyFor) await openHistory(historyFor);
    } catch (err: any) {
      setError(err?.message || 'Error');
    } finally {
      setBusyId(null);
    }
  };

  const decide = (e: LearningEntry, accion: string) => {
    let nota: string | undefined;
    if (accion === 'rechazar' || accion === 'observar' || (accion === 'aprobar' && e.conflictoCon.length > 0 && e.origen === 'auditor')) {
      const answer = window.prompt(
        accion === 'aprobar'
          ? 'Este aprendizaje contradice otros aprobados. Explicá por qué lo aprobás:'
          : 'Motivo:'
      );
      if (answer === null) return;
      nota = answer;
    }
    void act(() => postJson(`/api/learning/entries/${e.id}/decision`, { accion, nota }), 'Decisión registrada.', e.id);
  };

  const openHistory = async (id: string) => {
    setHistoryFor(id);
    try {
      const d = await getJson(`/api/learning/entries/${id}/versions`);
      setVersions(d.versions || []);
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el historial.');
    }
  };

  const latestRun = runs.find((r) => r.status === 'completado');

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand-blue shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900">Aprendizajes validados por Calidad</h2>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>Actualizar</span>
        </button>
      </div>

      <p className="text-xs text-slate-600 leading-relaxed">
        Cada corrección de un criterio es un aprendizaje independiente. La IA solo usa los <b>aprobados</b>, del grupo de
        entrenamiento, y siempre por debajo del glosario, las reglas PEC y las promociones vigentes. Los casos del grupo de
        prueba nunca se usan para entrenar: sirven para medir.
      </p>

      {/* Filtros */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        <Select label="Canal" value={filters.canal} onChange={(v) => setFilters({ ...filters, canal: v })} options={[...CANALES_AUDITADOS]} />
        <Select label="Formulario" value={filters.formulario} onChange={(v) => setFilters({ ...filters, formulario: v })} options={formularios} />
        <Select
          label="Criterio"
          value={filters.criterio}
          onChange={(v) => setFilters({ ...filters, criterio: v })}
          options={AUDIT_CRITERIA.map((c) => c.key)}
          labelOf={criterionLabel}
        />
        <Select label="Auditor" value={filters.auditor} onChange={(v) => setFilters({ ...filters, auditor: v })} options={auditors} />
        <Select
          label="Estado"
          value={filters.estado}
          onChange={(v) => setFilters({ ...filters, estado: v })}
          options={Object.keys(LEARNING_STATUS_LABELS)}
          labelOf={(k) => LEARNING_STATUS_LABELS[k as LearningStatus]}
        />
        <label className="text-[11px] text-slate-500 flex flex-col gap-0.5">
          Desde
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} className="border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-800" />
        </label>
        <label className="text-[11px] text-slate-500 flex flex-col gap-0.5">
          Hasta
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} className="border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-800" />
        </label>
      </div>

      {error && <p className="text-xs text-rose-700">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}

      {stats && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            <Tile label="Total" value={String(stats.totals.total)} />
            <Tile label="Aprobados" value={String(stats.totals.aprobado)} />
            <Tile label="Pendientes" value={String(stats.totals.pendiente)} />
            <Tile label="Rechazados" value={String(stats.totals.rechazado)} />
            <Tile label="En observación" value={String(stats.totals.observacion)} />
            <Tile label="Desactivados" value={String(stats.totals.desactivado)} />
            <Tile label="Coincidencia con auditores" value={fmt(stats.concordance.agreementPct)} hint={`${stats.concordance.criteriaCompared} criterios`} />
            <Tile label="Coincidencia PEC" value={fmt(stats.concordance.pecAgreementPct)} hint={`${stats.cases.total} casos (${stats.cases.prueba} de prueba)`} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Section title="Precisión por criterio (IA vs. Calidad)">
              {stats.perCriterion.length === 0 ? (
                <Empty />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-1 pr-2 font-medium">Criterio</th>
                      <th className="py-1 pr-2 font-medium text-right">Casos</th>
                      <th className="py-1 pr-2 font-medium text-right">Coincide</th>
                      <th className="py-1 font-medium">Errores de la IA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.perCriterion.map((c) => (
                      <tr key={c.key} className="border-t border-slate-100 align-top">
                        <td className="py-1 pr-2">{c.label}</td>
                        <td className="py-1 pr-2 text-right font-mono">{c.compared}</td>
                        <td className="py-1 pr-2 text-right font-mono">{fmt(c.agreementPct)}</td>
                        <td className="py-1 text-slate-600">
                          {Object.entries(c.byKind)
                            .map(([k, n]) => `${ERROR_KIND_LABELS[k as keyof typeof ERROR_KIND_LABELS]}: ${n}`)
                            .join(' · ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>

            <Section title="Evolución mensual">
              {stats.monthly.length === 0 ? (
                <Empty />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-1 pr-2 font-medium">Mes</th>
                      <th className="py-1 pr-2 font-medium text-right">Casos</th>
                      <th className="py-1 pr-2 font-medium text-right">Coincidencia</th>
                      <th className="py-1 font-medium text-right">PEC</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {stats.monthly.map((m) => (
                      <tr key={m.month} className="border-t border-slate-100">
                        <td className="py-1 pr-2">{m.month}</td>
                        <td className="py-1 pr-2 text-right">{m.cases}</td>
                        <td className="py-1 pr-2 text-right">{fmt(m.agreementPct)}</td>
                        <td className="py-1 text-right">{fmt(m.pecAgreementPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {stats.perCanal.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-2">
                  Por canal: {stats.perCanal.map((c) => `${c.canal} ${fmt(c.agreementPct)} (${c.compared})`).join(' · ')}
                </p>
              )}
            </Section>
          </div>

          <Section
            title="Errores recurrentes de la IA"
            action={
              canTrain ? (
                <button
                  type="button"
                  disabled={busyId === 'global'}
                  onClick={() =>
                    void act(async () => {
                      const d = await postJson('/api/learning/suggestions/generate', { minCount: 3 });
                      setNotice(`${d.created?.length || 0} sugerencia(s) nueva(s) pendiente(s) de aprobación.`);
                    }, 'Sugerencias generadas: quedan pendientes de aprobación.')
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Sugerir correcciones
                </button>
              ) : null
            }
          >
            {stats.recurring.length === 0 ? (
              <p className="text-xs text-slate-500">Ningún error se repitió 3 o más veces con los filtros actuales.</p>
            ) : (
              <ul className="text-xs text-slate-800 space-y-0.5">
                {stats.recurring.map((p) => (
                  <li key={p.patternKey}>
                    <b>{p.label}</b> · {p.canal}: IA "{p.geminiStatus}" → Calidad "{p.auditorStatus}" ({ERROR_KIND_LABELS[p.kind]}) ·{' '}
                    {p.count} veces
                  </li>
                ))}
              </ul>
            )}
            {(stats.exceptionsNotRecognized.length > 0 || stats.glossaryMisreads.length > 0) && (
              <p className="text-[11px] text-slate-500 mt-2">
                {stats.exceptionsNotRecognized.length > 0 &&
                  `Excepciones que la IA no reconoció: ${stats.exceptionsNotRecognized.map((x) => `${x.label} (${x.count})`).join(', ')}. `}
                {stats.glossaryMisreads.length > 0 &&
                  `Reglas del glosario citadas en correcciones: ${stats.glossaryMisreads.map((x) => `${x.regla} (${x.count})`).join(', ')}.`}
              </p>
            )}
          </Section>
        </>
      )}

      {/* Importar planilla de Calidad */}
      <QualitySheetImport canTrain={canTrain} onProcessed={load} />

      {/* Perfil de Calidad (solo decisiones humanas) */}
      <Section title="Cómo audita Calidad (lo que la IA toma de las planillas)">
        <p className="text-[11px] text-slate-500 mb-2">
          Sale solo de lo que decidió Calidad, así que se usa apenas subís una planilla, aunque las filas no se hayan procesado
          con la IA. Por cada criterio, la IA recibe con qué frecuencia Calidad lo marca como error y los motivos que escribe.
          En los criterios que Calidad casi nunca marca (menos del 2%), un error de la IA sin evidencia firme queda como
          advertencia sin descuento y se avisa para revisión. Los criterios PEC no se ajustan nunca.
        </p>
        {!humanProfile || humanProfile.profile.audits === 0 ? (
          <p className="text-xs text-slate-500">Todavía no hay auditorías de Calidad cargadas.</p>
        ) : (
          <div className="overflow-x-auto relative">
            <p className="text-xs text-slate-700 mb-1.5">
              {humanProfile.profile.audits} auditorías de Calidad · {humanProfile.profile.cleanPct ?? '—'}% sin ningún error ·{' '}
              {humanProfile.profile.avgErrorsPerAudit ?? '—'} errores por chat en promedio
              {humanProfile.profile.audits < humanProfile.minAudits
                ? ` · se empieza a usar con ${humanProfile.minAudits} auditorías`
                : !humanProfile.enabled
                  ? ' · apagado (LEARNING_HUMAN_PROFILE=false)'
                  : humanProfile.priorAdjust
                    ? ''
                    : ' · ajuste automático apagado (LEARNING_HUMAN_PRIOR=false)'}
            </p>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-2 font-medium">Criterio</th>
                  <th className="py-1 pr-2 font-medium text-right">Marcado por Calidad</th>
                  <th className="py-1 font-medium">Motivos más frecuentes</th>
                </tr>
              </thead>
              <tbody>
                {[...humanProfile.profile.criteria]
                  .filter((c) => c.n > 0)
                  .sort((a, b) => (b.ratePct || 0) - (a.ratePct || 0))
                  .map((c) => (
                    <tr key={c.key} className="border-t border-slate-100 align-top">
                      <td className="py-1 pr-2">{c.label}</td>
                      <td className={`py-1 pr-2 text-right font-mono ${c.errors === 0 ? 'text-slate-400' : 'text-slate-800'}`}>
                        {c.errors}/{c.n} ({c.ratePct ?? 0}%)
                      </td>
                      <td className="py-1 text-slate-600">
                        {c.reasons.length ? c.reasons.slice(0, 3).map((r) => `${r.texto}${r.veces > 1 ? ` (${r.veces})` : ''}`).join(' · ') : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Calibración contra Calidad */}
      <Section title="Calibración: dónde la IA se aparta del criterio de Calidad">
        <p className="text-[11px] text-slate-500 mb-2">
          Se calcula con las auditorías que Calidad revisó (solo grupo de entrenamiento). Los criterios con desvío se le
          avisan a la IA en cada auditoría para que corrija la tendencia. No cambia el glosario ni las reglas PEC.
        </p>
        {!calibration || calibration.overall.compared === 0 ? (
          <p className="text-xs text-slate-500">
            Todavía no hay auditorías revisadas por Calidad. Se empieza a calibrar a partir de 8 casos por criterio.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <p className="text-xs text-slate-700 mb-1.5">
              {calibration.casesUsed} auditorías revisadas · acuerdo general {calibration.overall.agreementPct ?? '—'}%
              {typeof calibration.overall.kappa === 'number' ? ` · kappa ${calibration.overall.kappa.toFixed(2)}` : ''}
            </p>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 pr-2 font-medium">Criterio</th>
                  <th className="py-1 pr-2 font-medium text-right">Casos</th>
                  <th className="py-1 pr-2 font-medium text-right">Acuerdo</th>
                  <th className="py-1 pr-2 font-medium text-right">Errores anulados por Calidad</th>
                  <th className="py-1 pr-2 font-medium text-right">Errores no detectados</th>
                  <th className="py-1 font-medium">Tendencia</th>
                </tr>
              </thead>
              <tbody>
                {calibration.criteria
                  .filter((c) => c.compared > 0)
                  .map((c) => (
                    <tr key={c.key} className="border-t border-slate-100">
                      <td className="py-1 pr-2">{c.label}</td>
                      <td className="py-1 pr-2 text-right font-mono">{c.compared}</td>
                      <td className="py-1 pr-2 text-right font-mono">{c.agreementPct ?? '—'}%</td>
                      <td className="py-1 pr-2 text-right font-mono">{c.fp}/{c.aiErrors}</td>
                      <td className="py-1 pr-2 text-right font-mono">{c.fn}/{c.humanErrors}</td>
                      <td className="py-1">
                        <span
                          className={
                            c.tendency === 'sobreexigente'
                              ? 'text-amber-700 font-semibold'
                              : c.tendency === 'permisiva'
                                ? 'text-rose-700 font-semibold'
                                : 'text-slate-500'
                          }
                        >
                          {CALIBRATION_LABELS[c.tendency]}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Banco de pruebas */}
      <Section
        title="Banco de pruebas: IA original vs. IA con aprendizajes"
        action={
          canTrain ? (
            <div className="flex items-center gap-2">
              <select value={evalCases} onChange={(e) => setEvalCases(Number(e.target.value))} className="border border-slate-200 rounded-md px-2 py-1 text-xs">
                {[5, 10, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} casos
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busyId === 'global' || runs.some((r) => r.status === 'corriendo')}
                onClick={() =>
                  void act(async () => {
                    const d = await postJson('/api/learning/eval/run', { maxCases: evalCases });
                    if (d.run?.status === 'pendiente_sin_ia') throw new Error(d.run.error);
                  }, 'Prueba iniciada. Cada caso se audita dos veces (sin y con aprendizajes).')
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue cursor-pointer disabled:opacity-50"
              >
                <FlaskConical className="w-3.5 h-3.5" /> Correr prueba
              </button>
            </div>
          ) : null
        }
      >
        <p className="text-[11px] text-slate-500 mb-2">
          Usa solo casos del grupo de prueba (nunca usados para entrenar). Cuesta dos auditorías por caso. Si la IA no está
          configurada, la prueba queda pendiente y no se informan resultados.
        </p>
        {latestRun?.metrics ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-2 font-medium">Métrica ({latestRun.metrics.original.cases} casos, {new Date(latestRun.createdAt).toLocaleString('es-AR')})</th>
                <th className="py-1 pr-2 font-medium text-right">IA original</th>
                <th className="py-1 font-medium text-right">Con aprendizajes</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {(
                [
                  ['Coincidencia exacta por criterio', (m: EvalMetrics) => fmt(m.exactMatchPct)],
                  ['Acuerdo con Calidad (kappa, 1 = idéntico)', (m: EvalMetrics) => (typeof m.kappa === 'number' ? m.kappa.toFixed(2) : '—')],
                  ['Precisión (errores marcados que eran errores)', (m: EvalMetrics) => fmt(m.precision)],
                  ['Recall (errores reales detectados)', (m: EvalMetrics) => fmt(m.recall)],
                  ['Falsos positivos', (m: EvalMetrics) => String(m.fp)],
                  ['Falsos negativos', (m: EvalMetrics) => String(m.fn)],
                  ['Coincidencia PEC', (m: EvalMetrics) => fmt(m.pecMatchPct)],
                  ['PEC no detectados', (m: EvalMetrics) => String(m.pecMissed)],
                  ['Coincidencia del veredicto final', (m: EvalMetrics) => fmt(m.verdictMatchPct)],
                  ['Diferencia media de puntaje', (m: EvalMetrics) => fmt(m.meanAbsScoreDiffPts, ' pts')]
                ] as [string, (m: EvalMetrics) => string][]
              ).map(([label, f]) => (
                <tr key={label} className="border-t border-slate-100">
                  <td className="py-1 pr-2 font-sans">{label}</td>
                  <td className="py-1 pr-2 text-right">{f(latestRun.metrics!.original)}</td>
                  <td className="py-1 text-right">{f(latestRun.metrics!.conAprendizaje)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {latestRun?.metrics?.revisionHumana && (
          <p className="text-[11px] text-slate-600 mt-1.5">
            Alertas de revisión humana: {latestRun.metrics.revisionHumana.flagged} criterios marcados; en{' '}
            {latestRun.metrics.revisionHumana.precisionPct ?? '—'}% Calidad decidió distinto que la IA (la alerta era útil). Cubrieron{' '}
            {latestRun.metrics.revisionHumana.coveragePct ?? '—'}% de los desacuerdos ({latestRun.metrics.revisionHumana.disagreementsFlagged} de{' '}
            {latestRun.metrics.revisionHumana.disagreements}).
          </p>
        )}
        {!latestRun?.metrics && (
          <p className="text-xs text-slate-500">Todavía no hay una prueba completada. Sin resultados comparativos no se puede afirmar que la IA mejoró.</p>
        )}
        {runs.length > 0 && (
          <ul className="text-[11px] text-slate-600 mt-2 space-y-0.5">
            {runs.slice(0, 5).map((r) => (
              <li key={r.id}>
                {new Date(r.createdAt).toLocaleString('es-AR')} · {r.status} · {r.createdBy}
                {r.error ? ` · ${r.error}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Lista */}
      <Section title={`Aprendizajes (${entries.length})`}>
        {entries.length === 0 ? (
          <p className="text-xs text-slate-500">
            No hay aprendizajes con estos filtros. Se crean desde una auditoría con IA: corregí los criterios y tocá "Entrenar IA
            con este chat".
          </p>
        ) : (
          <div className="space-y-2">
            {entries.map((e) => (
              <div key={e.id} className="border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${STATUS_CLASS[e.estado]}`}>
                    {LEARNING_STATUS_LABELS[e.estado]}
                  </span>
                  <b className="text-slate-900">{criterionLabel(e.criterio)}</b>
                  <span className="text-slate-600">
                    {e.origen === 'sugerencia_sistema' ? 'Sugerencia del sistema' : `IA "${e.geminiStatus || '—'}" → Calidad "${e.auditorStatus}"`} ·{' '}
                    {OUTCOME_LABELS[e.tipoResultado]} · {e.canal} · v{e.version}
                  </span>
                </div>
                <p className="text-xs text-slate-800">{e.justificacion}</p>
                {e.evidencia && <p className="text-[11px] text-slate-600">Evidencia: "{e.evidencia}"</p>}
                {e.reglaGlosario && <p className="text-[11px] text-slate-600">Regla: {e.reglaGlosario}</p>}
                {e.conflictoCon.length > 0 && (
                  <p className="text-[11px] text-indigo-700">
                    {e.origen === 'sugerencia_sistema'
                      ? `Basada en ${e.conflictoCon.length} correcciones.`
                      : `Contradice ${e.conflictoCon.length} aprendizaje(s) aprobado(s) en un contexto parecido.`}
                  </p>
                )}
                <p className="text-[11px] text-slate-500">
                  Creado por {e.createdBy} el {new Date(e.createdAt).toLocaleString('es-AR')}
                  {e.decidedBy ? ` · ${e.estado} por ${e.decidedBy}${e.decisionNote ? ` ("${e.decisionNote}")` : ''}` : ''}
                </p>

                {editing?.id === e.id ? (
                  <div className="space-y-1.5">
                    <input
                      value={editing.auditorStatus}
                      onChange={(ev) => setEditing({ ...editing, auditorStatus: ev.target.value })}
                      className="border border-slate-200 rounded-md px-2 py-1 text-xs"
                    />
                    <textarea
                      value={editing.justificacion}
                      onChange={(ev) => setEditing({ ...editing, justificacion: ev.target.value })}
                      rows={2}
                      className="w-full border border-slate-200 rounded-md p-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <Btn
                        onClick={() =>
                          void act(
                            () => postJson(`/api/learning/entries/${e.id}`, { justificacion: editing.justificacion, auditorStatus: editing.auditorStatus }, 'PATCH'),
                            'Cambios guardados. Vuelve a quedar pendiente de aprobación.',
                            e.id
                          ).then(() => setEditing(null))
                        }
                      >
                        Guardar
                      </Btn>
                      <Btn onClick={() => setEditing(null)}>Cancelar</Btn>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {canTrain && e.estado !== 'aprobado' && e.estado !== 'desactivado' && (
                      <Btn onClick={() => decide(e, 'aprobar')} disabled={busyId === e.id}>
                        <Check className="w-3 h-3" /> Aprobar
                      </Btn>
                    )}
                    {canTrain && e.estado !== 'rechazado' && <Btn onClick={() => decide(e, 'rechazar')}>Rechazar</Btn>}
                    {canTrain && e.estado !== 'observacion' && <Btn onClick={() => decide(e, 'observar')}>En observación</Btn>}
                    {canTrain && e.estado !== 'desactivado' && <Btn onClick={() => decide(e, 'desactivar')}>Desactivar</Btn>}
                    {canTrain && e.estado === 'desactivado' && <Btn onClick={() => decide(e, 'reactivar')}>Reactivar</Btn>}
                    {canTrain && e.origen === 'auditor' && (
                      <Btn onClick={() => setEditing({ id: e.id, justificacion: e.justificacion, auditorStatus: e.auditorStatus })}>Editar</Btn>
                    )}
                    <Btn onClick={() => (historyFor === e.id ? setHistoryFor(null) : void openHistory(e.id))}>
                      <History className="w-3 h-3" /> Historial
                    </Btn>
                  </div>
                )}

                {historyFor === e.id && (
                  <ol className="mt-1 border-t border-slate-100 pt-1.5 space-y-1 text-[11px] text-slate-700">
                    {versions.map((v, idx) => {
                      const prev = idx > 0 ? versions[idx - 1].snapshot : null;
                      const changes = prev
                        ? (['auditorStatus', 'justificacion', 'evidencia', 'reglaGlosario', 'estado'] as const).filter(
                            (f) => JSON.stringify(prev[f]) !== JSON.stringify(v.snapshot[f])
                          )
                        : [];
                      return (
                        <li key={`${v.version}-${idx}`} className="flex flex-wrap items-center gap-2">
                          <span className="font-mono">v{v.version}</span>
                          <span>
                            {v.action} por {v.actor} · {new Date(v.createdAt).toLocaleString('es-AR')}
                            {v.note ? ` · ${v.note}` : ''}
                            {changes.length ? ` · cambió: ${changes.join(', ')}` : ''}
                          </span>
                          {canTrain && v.version !== e.version && (
                            <button
                              type="button"
                              className="text-brand-blue font-semibold cursor-pointer"
                              onClick={() => void act(() => postJson(`/api/learning/entries/${e.id}/revert`, { version: v.version }), `Revertido a v${v.version} (queda en el historial).`, e.id)}
                            >
                              Revertir a esta versión
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
};

const Tile: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="border border-slate-200 rounded-lg p-2.5">
    <div className="text-[11px] font-medium text-slate-500">{label}</div>
    <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{value}</div>
    {hint && <div className="text-[10px] text-slate-500">{hint}</div>}
  </div>
);

const CALIBRATION_LABELS: Record<CalibrationReport['criteria'][number]['tendency'], string> = {
  sobreexigente: 'Más estricta que Calidad',
  permisiva: 'Más permisiva que Calidad',
  alineada: 'Alineada',
  pocos_datos: 'Pocos datos'
};

const Section: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode }> = ({ title, action, children }) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
      {action}
    </div>
    {children}
  </div>
);

const Empty = () => <p className="text-xs text-slate-500">Sin datos todavía.</p>;

const Btn: React.FC<{ onClick: () => void; disabled?: boolean; children: React.ReactNode }> = ({ onClick, disabled, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
  >
    {children}
  </button>
);

const Select: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  labelOf?: (v: string) => string;
}> = ({ label, value, onChange, options, labelOf }) => (
  <label className="text-[11px] text-slate-500 flex flex-col gap-0.5">
    {label}
    <select value={value} onChange={(e) => onChange(e.target.value)} className="border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-800 bg-white">
      <option value="">Todos</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {labelOf ? labelOf(o) : o}
        </option>
      ))}
    </select>
  </label>
);
