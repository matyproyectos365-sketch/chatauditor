import React from 'react';
import { Database, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ChatAudit } from '../types';

interface SystemCrossCheckCardProps {
  systemCrossCheck?: ChatAudit['systemCrossCheck'];
}

export const SystemCrossCheckCard: React.FC<SystemCrossCheckCardProps> = ({
  systemCrossCheck
}) => {
  if (!systemCrossCheck) return null;

  const { sourcesAnalyzed = [], summary, discrepancies = [] } = systemCrossCheck;

  return (
    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Database className="w-4 h-4 text-brand-blue shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Análisis Cruzado Multi-Sistema (Chat / PDF + Botmaker + CRMs)
            </h3>
            <p className="text-xs text-slate-500">
              Fuentes evaluadas: {sourcesAnalyzed.length > 0 ? sourcesAnalyzed.join(' · ') : 'Conversación'}
            </p>
          </div>
        </div>

        <span className="text-xs font-mono tabular-nums text-slate-600">
          {discrepancies.length} hallazgo{discrepancies.length === 1 ? '' : 's'} de cruce
        </span>
      </div>

      <div className="p-5 space-y-4">
        {summary && (
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{summary}</p>
        )}

        {discrepancies.length > 0 && (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {discrepancies.map((item, idx) => {
              const isCritical = item.severity === 'CRITICA';
              const isOk = item.severity === 'OK';

              return (
                <div
                  key={`${item.system}-${idx}`}
                  className={`p-4 space-y-2 ${
                    isCritical
                      ? 'bg-rose-50/40'
                      : isOk
                        ? 'bg-emerald-50/30'
                        : 'bg-amber-50/30'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-bold text-slate-900">{item.system}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-medium text-slate-600">{item.criterionRelated}</span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        isCritical
                          ? 'text-rose-700'
                          : isOk
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {isOk ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {item.severity}
                    </span>
                  </div>

                  <p className="text-xs text-slate-800 leading-relaxed">{item.finding}</p>

                  {(item.expectedFromSystem || item.reportedInChat) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-[11px]">
                      <div className="bg-white/80 border border-slate-200 rounded-md p-2.5">
                        <span className="font-semibold text-slate-600 block mb-0.5">
                          Dato registrado en sistema:
                        </span>
                        <span className="text-slate-800 font-mono">
                          {item.expectedFromSystem || 'Sin dato'}
                        </span>
                      </div>
                      <div className="bg-white/80 border border-slate-200 rounded-md p-2.5">
                        <span className="font-semibold text-slate-600 block mb-0.5">
                          Evidencia en conversación:
                        </span>
                        <span className="text-slate-800">
                          {item.reportedInChat || 'Sin mención'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
