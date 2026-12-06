import React, { useState } from 'react';
import { LlmProviderId, QARetentionReport, RigidityAppliedSummary } from '../types';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Copy,
  Check,
  ShieldAlert,
  Tag,
  BookOpen,
  FileCheck2,
  Search,
  SlidersHorizontal,
  Lightbulb,
  BellRing
} from 'lucide-react';

interface QARetentionReportCardProps {
  qaReport?: QARetentionReport;
  rigidityApplied?: RigidityAppliedSummary;
  llmProviderUsed?: LlmProviderId;
  onHighlightEvidence?: (snippet: string) => void;
}

const buildMarkdownDictamen = (report: QARetentionReport): string => {
  const errores = report.evaluacionGlosario?.erroresDetectados || [];
  const nombresErrores =
    errores.length > 0
      ? errores.map((e) => `${e.nombreExactoError}${e.puntajeDescontado ? ` (${e.puntajeDescontado})` : ''}`).join(', ')
      : 'Sin errores';

  const detalleEvidencia =
    errores.length > 0
      ? errores
          .map(
            (e, idx) =>
              `     ${idx + 1}. **${e.nombreExactoError}** [${e.tipoImpacto}]: "${e.fragmentoEvidencia}" — ${e.justificacionGlosario}`
          )
          .join('\n')
      : '     Sin desvíos detectados según el Glosario de Calidad BOT.';

  return [
    `1. **Resumen de la Gestión:** ${report.resumenGestion}`,
    `2. **Auditoría de Promociones de Retención:**`,
    `   - *Canal / Base aplicada:* ${report.auditoriaPromociones.canalBaseAplicada || 'No especificado en la documentación adjunta'}`,
    `   - *Perfil de cliente:* ${report.auditoriaPromociones.perfilClienteDetectado || 'No especificado en la documentación adjunta'}`,
    `   - *Promoción ofrecida:* ${report.auditoriaPromociones.promocionOfrecida}`,
    `   - *Estado según base:* ${report.auditoriaPromociones.estadoSegunBase}`,
    `   - *Justificación:* ${report.auditoriaPromociones.justificacion}`,
    `3. **Evaluación según Glosario de Calidad:**`,
    `   - *Errores detectados:* ${nombresErrores}`,
    `   - *Tipo de impacto:* ${report.evaluacionGlosario.tipoImpactoGeneral}`,
    `   - *Detalle y evidencia:*\n${detalleEvidencia}`,
    `4. **Dictamen Final:** ${report.dictamenFinal} — ${report.justificacionDictamen}`
  ].join('\n');
};

export const QARetentionReportCard: React.FC<QARetentionReportCardProps> = ({
  qaReport,
  rigidityApplied,
  llmProviderUsed,
  onHighlightEvidence
}) => {
  const [copied, setCopied] = useState(false);

  if (!qaReport) return null;

  const isPec =
    qaReport.dictamenFinal.toUpperCase().includes('PEC') ||
    qaReport.evaluacionGlosario?.tipoImpactoGeneral?.toUpperCase().includes('PEC');
  const isApproved =
    !isPec && qaReport.dictamenFinal.toLowerCase().startsWith('aprobado');

  const promoState = qaReport.auditoriaPromociones?.estadoSegunBase || 'No aplica';
  const promoIsCorrect = promoState.toLowerCase() === 'correcta';
  const promoIsIncorrect = promoState.toLowerCase() === 'incorrecta';

  const errores = qaReport.evaluacionGlosario?.erroresDetectados || [];
  const hasRealErrors =
    errores.length > 0 &&
    !errores.every(
      (e) =>
        e.nombreExactoError.toLowerCase().includes('sin error') ||
        e.tipoImpacto.toLowerCase() === 'cumple'
    );

  const handleCopyMarkdown = () => {
    navigator.clipboard.writeText(buildMarkdownDictamen(qaReport));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleLocateQuote = (quote: string) => {
    if (!onHighlightEvidence || !quote) return;
    const cleaned = quote.replace(/^["'«]+|["'»]+$/g, '').trim();
    const snippet = cleaned.length > 36 ? cleaned.slice(0, 36).trim() : cleaned;
    onHighlightEvidence(snippet);
  };

  return (
    <section className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              isApproved
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {isApproved ? (
              <FileCheck2 className="w-4 h-4" />
            ) : (
              <ShieldAlert className="w-4 h-4" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Dictamen QA Senior de Retención y Promociones
            </h2>
            <p className="text-xs text-slate-500">
              Evaluación contra Base de Promociones 01.10.2026 y Glosario de Calidad BOT
              {llmProviderUsed
                ? ` · Motor: ${llmProviderUsed === 'copilot' ? 'Copilot API' : 'Gemini'}`
                : ''}
              {rigidityApplied
                ? ` · Rigidez ${rigidityApplied.strictnessMode} (hasta ${rigidityApplied.flexibilityThreshold} OM)${
                    typeof rigidityApplied.aiSensitivityThreshold === 'number'
                      ? ` · Sensibilidad IA ${rigidityApplied.aiSensitivityThreshold.toFixed(2)}`
                      : ''
                  }`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div
            className={`inline-flex items-center gap-1.5 text-xs font-bold ${
              isApproved ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {isApproved ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <XCircle className="w-4 h-4" />
            )}
            <span>{qaReport.dictamenFinal}</span>
          </div>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              copied
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Dictamen Copiado' : 'Copiar Dictamen'}</span>
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* 1. RESUMEN DE LA GESTIÓN */}
        <div className="space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            1. Resumen de la Gestión
          </h3>
          <p className="text-sm text-slate-800 leading-relaxed bg-slate-50/70 border border-slate-200 rounded-lg p-4">
            {qaReport.resumenGestion}
          </p>
        </div>

        {/* 2. AUDITORÍA DE PROMOCIONES DE RETENCIÓN */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-brand-blue" />
              2. Auditoría de Promociones de Retención
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {qaReport.auditoriaPromociones.canalBaseAplicada || 'Base 01.10.2026'}
              {qaReport.auditoriaPromociones.perfilClienteDetectado
                ? ` · ${qaReport.auditoriaPromociones.perfilClienteDetectado}`
                : ''}
            </span>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-slate-50/60">
              <div className="p-3.5 md:col-span-2 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500">Promoción ofrecida</div>
                <div className="text-xs font-semibold text-slate-900">
                  {qaReport.auditoriaPromociones.promocionOfrecida || 'Ninguna'}
                </div>
              </div>
              <div className="p-3.5 space-y-1">
                <div className="text-[11px] font-semibold text-slate-500">Estado según base</div>
                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                    promoIsCorrect
                      ? 'text-emerald-700'
                      : promoIsIncorrect
                        ? 'text-rose-700'
                        : 'text-slate-600'
                  }`}
                >
                  {promoIsCorrect ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : promoIsIncorrect ? (
                    <XCircle className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{promoState}</span>
                </div>
              </div>
            </div>
            <div className="p-4 bg-white border-t border-slate-200 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">
                Justificación (regla de la Base de Promociones)
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {qaReport.auditoriaPromociones.justificacion}
              </p>
            </div>
          </div>
        </div>

        {/* 3. EVALUACIÓN SEGÚN GLOSARIO DE CALIDAD */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-brand-blue" />
              3. Evaluación según Glosario de Calidad
            </h3>
            <span
              className={`text-xs font-semibold ${
                qaReport.evaluacionGlosario.tipoImpactoGeneral.toUpperCase().includes('PEC')
                  ? 'text-rose-700'
                  : qaReport.evaluacionGlosario.tipoImpactoGeneral.toLowerCase().includes('no crítico') ||
                      qaReport.evaluacionGlosario.tipoImpactoGeneral.toLowerCase().includes('advertencia') ||
                      qaReport.evaluacionGlosario.tipoImpactoGeneral.toLowerCase().includes('oportunidad de mejora')
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              Impacto general: {qaReport.evaluacionGlosario.tipoImpactoGeneral}
            </span>
          </div>

          {rigidityApplied &&
            (rigidityApplied.matchedCriticalKeywords.length > 0 ||
              rigidityApplied.matchedImprovementKeywords.length > 0 ||
              (rigidityApplied.matchedSensitiveAlertKeywords?.length || 0) > 0) && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-brand-blue" />
                  Palabras clave activadas ({rigidityApplied.strictnessMode}):
                </span>
                {rigidityApplied.matchedCriticalKeywords.map((kw) => (
                  <span
                    key={`crit-${kw}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 border border-rose-300 text-rose-900 font-medium"
                  >
                    <ShieldAlert className="w-3 h-3 text-rose-600" />
                    PEC: {kw}
                  </span>
                ))}
                {rigidityApplied.matchedImprovementKeywords.map((kw) => (
                  <span
                    key={`imp-${kw}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 font-medium"
                  >
                    <Lightbulb className="w-3 h-3 text-amber-600" />
                    OM: {kw}
                  </span>
                ))}
                {(rigidityApplied.matchedSensitiveAlertKeywords || []).map((kw) => (
                  <span
                    key={`sens-${kw}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 border border-blue-300 text-slate-900 font-medium"
                  >
                    <BellRing className="w-3 h-3 text-brand-blue" />
                    Sensible: {kw}
                  </span>
                ))}
              </div>
            )}

          {!hasRealErrors ? (
            <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Sin errores detectados:</strong> La interacción cumple con las pautas vigentes del Glosario de Calidad BOT.
              </span>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
              {errores.map((err, idx) => {
                const errIsPec = err.tipoImpacto.toUpperCase().includes('PEC');
                return (
                  <div
                    key={idx}
                    className={`p-4 space-y-2 ${
                      errIsPec ? 'bg-rose-50/40' : 'bg-white'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {errIsPec ? (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-slate-900">
                          {err.nombreExactoError}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                        <span
                          className={`font-semibold ${
                            errIsPec ? 'text-rose-700' : 'text-amber-700'
                          }`}
                        >
                          {err.tipoImpacto}
                        </span>
                        {err.puntajeDescontado && (
                          <span className="text-slate-500">· {err.puntajeDescontado}</span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">
                      {err.justificacionGlosario}
                    </p>

                    {err.fragmentoEvidencia && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                        <p className="text-xs font-mono text-slate-600 bg-slate-100/80 border border-slate-200 rounded-md px-2.5 py-1.5 flex-1">
                          “{err.fragmentoEvidencia}”
                        </p>
                        {onHighlightEvidence && (
                          <button
                            type="button"
                            onClick={() => handleLocateQuote(err.fragmentoEvidencia)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-md text-[11px] font-medium text-brand-blue transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                            <span>Ubicar en chat</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. DICTAMEN FINAL */}
        <div
          className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isApproved
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-rose-50/70 border-rose-200'
          }`}
        >
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              4. Dictamen Final
            </div>
            <div
              className={`text-base font-bold ${
                isApproved ? 'text-emerald-900' : 'text-rose-900'
              }`}
            >
              {qaReport.dictamenFinal}
            </div>
            <p
              className={`text-xs leading-relaxed ${
                isApproved ? 'text-emerald-800' : 'text-rose-800'
              }`}
            >
              {qaReport.justificacionDictamen}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
