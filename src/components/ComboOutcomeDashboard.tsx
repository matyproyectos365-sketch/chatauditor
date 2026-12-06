import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Layers } from 'lucide-react';
import { loadStoredAudits, type StoredAuditSummary } from '../utils/auditStorage';
import { computeComboStats } from '../utils/comboStats';

// Validados con el script de paleta (deuteranopía ΔE 10,2; contraste >= 3:1 sobre blanco).
const FAVORABLE = '#0d9488';
const DESFAVORABLE = '#e11d48';

interface Props {
  refreshTrigger?: number;
  fromMonth?: string; // 'YYYY-MM' | ''
  toMonth?: string;
}

/**
 * Tablero por combo: auditorías favorables (aprobadas sin PEC) y desfavorables
 * (reprobadas o con PEC) según el producto/combo del cliente que detecta la IA.
 */
export const ComboOutcomeDashboard: React.FC<Props> = ({ refreshTrigger = 0, fromMonth = '', toMonth = '' }) => {
  const [audits, setAudits] = useState<StoredAuditSummary[]>(() => loadStoredAudits());
  const [canal, setCanal] = useState('ALL');

  useEffect(() => {
    setAudits(loadStoredAudits());
  }, [refreshTrigger]);

  const canales = useMemo(() => Array.from(new Set(audits.map((a) => a.canalAuditado).filter(Boolean))).sort(), [audits]);

  const filtered = useMemo(
    () =>
      audits.filter((a) => {
        const month = String(a.fechaConversacion || '').slice(0, 7);
        if (fromMonth && month < fromMonth) return false;
        if (toMonth && month > toMonth) return false;
        if (canal !== 'ALL' && a.canalAuditado !== canal) return false;
        return true;
      }),
    [audits, fromMonth, toMonth, canal]
  );

  const rows = useMemo(() => computeComboStats(filtered), [filtered]);
  const total = filtered.length;
  const favorables = rows.reduce((s, r) => s + r.favorables, 0);
  const sinCombo = rows.find((r) => r.combo === 'Sin combo detectado')?.total || 0;
  const chartData = rows.map((r) => ({ ...r, name: r.combo }));
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-brand-blue" /> Resultados por combo
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Favorable: auditoría aprobada sin PEC. Desfavorable: reprobada o con PEC. El combo es el que la IA detectó en el chat.
          </p>
        </div>
        <label className="text-xs text-slate-600 flex items-center gap-2">
          Canal
          <select value={canal} onChange={(e) => setCanal(e.target.value)} className="border border-slate-200 rounded-md px-2 py-1 text-xs">
            <option value="ALL">Todos</option>
            {canales.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      {total === 0 ? (
        <p className="text-xs text-slate-500">No hay auditorías en el período elegido.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Auditorías" value={String(total)} />
            <Stat label="Favorables" value={`${favorables}`} sub={`${Math.round((favorables / total) * 100)}%`} />
            <Stat label="Desfavorables" value={`${total - favorables}`} sub={`${Math.round(((total - favorables) / total) * 100)}%`} />
          </div>

          <div style={{ height: Math.max(160, chartData.length * 44 + 60) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: narrow ? 8 : 24, bottom: 4, left: 0 }} barCategoryGap={10} maxBarSize={28}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={narrow ? 110 : 170} tick={{ fontSize: narrow ? 10 : 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
                  formatter={(v: any, n: any) => [v, n]}
                  labelFormatter={(l: any) => {
                    const r = rows.find((x) => x.combo === l);
                    return r ? `${l} · ${r.favorablePct}% favorable` : l;
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12 }}
                  itemSorter={(item: any) => (item?.value === 'Favorables' ? 0 : 1)}
                  formatter={(v: any) => <span style={{ color: '#334155' }}>{v}</span>}
                />
                <Bar dataKey="favorables" name="Favorables" stackId="r" fill={FAVORABLE} stroke="#fff" strokeWidth={2}>
                  <LabelList dataKey="favorables" position="insideLeft" style={{ fill: '#fff', fontSize: 11, fontWeight: 600 }} formatter={(v: any) => (v ? v : '')} />
                </Bar>
                <Bar dataKey="desfavorables" name="Desfavorables" stackId="r" fill={DESFAVORABLE} stroke="#fff" strokeWidth={2} radius={[0, 4, 4, 0]}>
                  <LabelList dataKey="desfavorables" position="insideRight" style={{ fill: '#fff', fontSize: 11, fontWeight: 600 }} formatter={(v: any) => (v ? v : '')} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="overflow-x-auto relative">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1.5 pr-2 font-medium">Combo</th>
                  <th className="py-1.5 pr-2 font-medium text-right">Auditorías</th>
                  <th className="py-1.5 pr-2 font-medium text-right">Favorables</th>
                  <th className="py-1.5 pr-2 font-medium text-right">Desfavorables</th>
                  <th className="py-1.5 pr-2 font-medium text-right">% favorable</th>
                  <th className="py-1.5 pr-2 font-medium text-right">Con PEC</th>
                  <th className="py-1.5 pr-2 font-medium text-right">Promo incorrecta</th>
                  <th className="py-1.5 font-medium text-right">Retenidos / bajas</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.combo} className="border-t border-slate-100">
                    <td className="py-1.5 pr-2 text-slate-800 whitespace-nowrap">{r.combo}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{r.total}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{r.favorables}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{r.desfavorables}</td>
                    <td className="py-1.5 pr-2 text-right font-mono font-semibold">{r.favorablePct}%</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{r.conPec}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{r.promoIncorrecta}</td>
                    <td className="py-1.5 text-right font-mono">
                      {r.retenidos} / {r.bajas}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sinCombo > 0 && (
            <p className="text-[11px] text-slate-500">
              {sinCombo} {sinCombo === 1 ? 'auditoría no tiene' : 'auditorías no tienen'} el combo del cliente: son de antes de que la IA lo
              detectara o el chat no lo menciona.
            </p>
          )}
        </>
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="border border-slate-200 rounded-xl px-3 py-2.5">
    <p className="text-[11px] text-slate-500">{label}</p>
    <p className="text-xl font-semibold text-slate-900 font-mono">
      {value}
      {sub && <span className="text-xs text-slate-500 font-sans font-normal ml-1.5">{sub}</span>}
    </p>
  </div>
);
