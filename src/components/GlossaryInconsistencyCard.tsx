import React, { useState } from 'react';
import { GlossaryInconsistency } from '../types';
import { BookOpen, AlertTriangle, ShieldAlert, CheckCircle, Info, ChevronRight } from 'lucide-react';

interface GlossaryInconsistencyCardProps {
  glossaryAnalysis?: {
    glossaryTermsUsed: string[];
    inconsistencies: GlossaryInconsistency[];
    summary: string;
  };
  onHighlightTerm?: (term: string) => void;
}

export const GlossaryInconsistencyCard: React.FC<GlossaryInconsistencyCardProps> = ({
  glossaryAnalysis,
  onHighlightTerm
}) => {
  const [filterSeverity, setFilterSeverity] = useState<string>('TODAS');

  if (!glossaryAnalysis) return null;

  const { glossaryTermsUsed = [], inconsistencies = [], summary = '' } = glossaryAnalysis;

  const criticalCount = inconsistencies.filter(i => i.severity === 'CRITICA' || i.severity === 'CRÍTICA').length;
  const moderateCount = inconsistencies.filter(i => i.severity === 'MODERADA').length;
  const minorCount = inconsistencies.filter(i => i.severity === 'LEVE').length;

  const filteredInconsistencies = inconsistencies.filter(i => {
    if (filterSeverity === 'TODAS') return true;
    return i.severity === filterSeverity;
  });

  const getSeverityLabel = (sev: string) => {
    const isCrit = sev === 'CRITICA' || sev === 'CRÍTICA';
    const isMod = sev === 'MODERADA';
    if (isCrit) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
          <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
          Crítica
        </span>
      );
    }
    if (isMod) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
          Moderada
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
        <Info className="w-3.5 h-3.5 text-slate-500" />
        Leve
      </span>
    );
  };

  const getTypeLabel = (typeStr: string) => {
    switch (typeStr) {
      case 'USO_INCORRECTO': return 'Uso Incorrecto de Término';
      case 'OMISION': return 'Omisión de Término Obligatorio';
      case 'INFORMACION_ERRONEA': return 'Información Errónea';
      case 'PROMO_NO_AUTORIZADA': return 'Promoción No Autorizada';
      default: return typeStr || 'Inconsistencia de Término';
    }
  };

  return (
    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="bg-slate-900 text-white px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-sm font-semibold text-white">
                Análisis de Glosario e Inconsistencias
              </h3>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className={`text-xs font-medium ${inconsistencies.length === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {inconsistencies.length === 0
                  ? 'Sin desvíos terminológicos'
                  : `${inconsistencies.length} anomalía${inconsistencies.length > 1 ? 's' : ''} detectada${inconsistencies.length > 1 ? 's' : ''}`}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Alineación de la conversación de chat con las políticas y terminología oficial BO
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
          <span className="text-rose-400">Críticas: <strong>{criticalCount}</strong></span>
          <span className="text-slate-600" aria-hidden="true">/</span>
          <span className="text-amber-400">Moderadas: <strong>{moderateCount}</strong></span>
          <span className="text-slate-600" aria-hidden="true">/</span>
          <span className="text-slate-300">Leves: <strong>{minorCount}</strong></span>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {summary && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <h4 className="text-xs font-semibold text-slate-700 mb-1">
              Resumen de Evaluación Terminológica
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              {summary}
            </p>
          </div>
        )}

        {glossaryTermsUsed.length > 0 && (
          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-700 block">
              Términos del glosario detectados en el chat ({glossaryTermsUsed.length})
            </span>
            <div className="flex flex-wrap gap-2">
              {glossaryTermsUsed.map((term, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onHighlightTerm?.(term)}
                  className="px-2.5 py-1 bg-white border border-slate-200 hover:border-brand-blue hover:text-brand-blue rounded-md text-xs font-medium text-slate-700 transition-colors flex items-center gap-1 group whitespace-nowrap shrink-0"
                  title={`Filtrar chat por "${term}"`}
                >
                  <span>{term}</span>
                  <ChevronRight className="w-3 h-3 text-slate-400 group-hover:text-brand-blue" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Detalle de Inconsistencias y Desvíos ({inconsistencies.length})
            </span>

            {inconsistencies.length > 0 && (
              <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                {(['TODAS', 'CRITICA', 'MODERADA', 'LEVE'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setFilterSeverity(sev)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterSeverity === sev
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sev === 'CRITICA' ? 'Críticas' : sev === 'MODERADA' ? 'Moderadas' : sev === 'LEVE' ? 'Leves' : 'Todas'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {inconsistencies.length === 0 ? (
            <div className="p-6 bg-emerald-50/60 border border-emerald-200 rounded-xl text-center space-y-1.5">
              <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                <CheckCircle className="w-5 h-5" />
              </div>
              <h4 className="text-xs font-semibold text-emerald-900">
                Sin inconsistencias detectadas
              </h4>
              <p className="text-xs text-emerald-700 max-w-md mx-auto">
                El operador respetó la terminología oficial, los tiempos de SLA y las políticas establecidas en el glosario.
              </p>
            </div>
          ) : filteredInconsistencies.length === 0 ? (
            <div className="p-6 text-center text-slate-500 text-xs bg-slate-50 border border-slate-200 rounded-xl">
              No hay inconsistencias con el filtro seleccionado.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
              {filteredInconsistencies.map((inc, idx) => (
                <div key={idx} className="p-4 bg-white space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono tabular-nums text-xs text-slate-500">#{idx + 1}</span>
                      <h4 className="text-sm font-semibold text-slate-900">{inc.term}</h4>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-xs text-slate-500">{getTypeLabel(inc.inconsistencyType)}</span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {getSeverityLabel(inc.severity)}
                      {inc.term && (
                        <button
                          type="button"
                          onClick={() => onHighlightTerm?.(inc.term)}
                          className="text-xs font-medium text-brand-blue hover:underline whitespace-nowrap shrink-0"
                        >
                          Buscar en chat &rarr;
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">
                        Regla / Política del Glosario
                      </span>
                      <p className="text-slate-800 leading-relaxed">{inc.expectedDefinitionOrPolicy}</p>
                    </div>

                    <div className="p-3 bg-rose-50/50 border border-rose-200 rounded-lg">
                      <span className="text-[11px] font-semibold text-rose-700 block mb-1">
                        Conducta o Texto Detectado
                      </span>
                      <p className="text-rose-950 leading-relaxed">{inc.detectedUsage}</p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    <strong className="text-slate-800">Observación: </strong>
                    {inc.explanation}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
