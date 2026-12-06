import React, { useMemo, useState } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import type { ChatAudit } from '../types';
import { apiFetch } from '../lib/apiFetch';
import {
  AUDIT_CRITERIA,
  computeCriterionCorrections,
  extractCriteriaObservations,
  extractCriteriaStatuses
} from '../utils/learningFeedback';

interface Props {
  aiAudit: ChatAudit;
  humanAudit: ChatAudit;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

interface Draft {
  justificacion: string;
  evidencia: string;
  reglaGlosario: string;
  excepcionAutorizada: boolean;
}

/**
 * Envía la auditoría corregida a Calidad: un aprendizaje por criterio corregido,
 * con justificación obligatoria. Queda "pendiente" hasta que alguien con permiso
 * de entrenar lo apruebe.
 */
export const LearningSubmitDialog: React.FC<Props> = ({ aiAudit, humanAudit, onClose, onSubmitted }) => {
  const corrections = useMemo(() => computeCriterionCorrections(aiAudit, humanAudit), [aiAudit, humanAudit]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      corrections.map((c) => [c.key, { justificacion: c.humanNote || '', evidencia: '', reglaGlosario: '', excepcionAutorizada: false }])
    )
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setField = (key: string, field: keyof Draft, value: string | boolean) =>
    setDrafts((prev) => ({ ...prev, [key]: { ...prev[key], [field]: value } }));

  const submit = async () => {
    setError(null);
    const missing = corrections.filter((c) => !drafts[c.key]?.justificacion.trim());
    if (missing.length > 0) {
      setError(`Falta la justificación en: ${missing.map((m) => m.label).join(', ')}.`);
      return;
    }
    const statuses = extractCriteriaStatuses(humanAudit);
    const observaciones = extractCriteriaObservations(humanAudit);
    const reviews: Record<string, unknown> = {};
    for (const [key, status] of Object.entries(statuses)) {
      const d = drafts[key];
      reviews[key] = {
        status,
        observacion: observaciones[key] || '',
        ...(d
          ? {
              justificacion: d.justificacion.trim(),
              evidencia: d.evidencia.trim(),
              reglaGlosario: d.reglaGlosario.trim(),
              excepcionAutorizada: d.excepcionAutorizada
            }
          : {})
      };
    }
    setSending(true);
    try {
      const res = await apiFetch('/api/learning/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auditRef: aiAudit.auditRef,
          reviews,
          referenceScore: humanAudit.overallScore,
          referencePec: humanAudit.tuvoCritico === 'Sí',
          referenceDictamen: humanAudit.qaReport?.dictamenFinal || null
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
      const n = Array.isArray(data?.entries) ? data.entries.length : 0;
      const conflicts = Array.isArray(data?.entries) ? data.entries.filter((e: any) => e.estado === 'observacion').length : 0;
      onSubmitted(
        n === 0
          ? 'Auditoría guardada como referencia (sin correcciones). Cuenta para medir la coincidencia de la IA.'
          : `${n} corrección${n === 1 ? '' : 'es'} enviada${n === 1 ? '' : 's'} a Calidad. Quedan pendientes de aprobación${conflicts ? ` (${conflicts} en observación por contradecir aprendizajes aprobados)` : ''}.`
      );
    } catch (err: any) {
      setError(err?.message || 'No se pudo enviar.');
    } finally {
      setSending(false);
    }
  };

  const critical = new Set(AUDIT_CRITERIA.filter((c) => c.critical).map((c) => c.key));

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center overflow-y-auto p-4">
      <div className="bg-white rounded-xl border border-slate-200 w-full max-w-3xl my-8 p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Enviar correcciones a Calidad</h2>
            <p className="text-xs text-slate-600 mt-1">
              Cada criterio corregido se guarda como un aprendizaje independiente y queda pendiente hasta que un supervisor
              lo apruebe. La IA solo usa aprendizajes aprobados, y nunca por encima del glosario ni de las reglas PEC.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>

        {corrections.length === 0 ? (
          <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
            No cambiaste ningún criterio respecto de lo que dijo la IA. Igual podés enviarla: queda como auditoría de
            referencia y sirve para medir cuánto coincide la IA con Calidad.
          </p>
        ) : (
          <div className="space-y-3">
            {corrections.map((c) => {
              const d = drafts[c.key];
              const isPec = critical.has(c.key);
              return (
                <div key={c.key} className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="text-xs text-slate-800">
                    <span className="font-semibold">{c.label}</span>: la IA marcó "{c.aiStatus}", vos "{c.humanStatus}"
                    {isPec && <span className="ml-1 text-rose-700 font-semibold">· criterio PEC</span>}
                  </div>
                  <textarea
                    value={d.justificacion}
                    onChange={(e) => setField(c.key, 'justificacion', e.target.value)}
                    placeholder="Justificación (obligatoria): por qué corresponde este resultado"
                    rows={2}
                    className="w-full border border-slate-200 rounded-md p-2 text-xs"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      value={d.evidencia}
                      onChange={(e) => setField(c.key, 'evidencia', e.target.value)}
                      placeholder="Evidencia: frase del chat"
                      className="border border-slate-200 rounded-md p-2 text-xs"
                    />
                    <input
                      value={d.reglaGlosario}
                      onChange={(e) => setField(c.key, 'reglaGlosario', e.target.value)}
                      placeholder="Regla del glosario relacionada"
                      className="border border-slate-200 rounded-md p-2 text-xs"
                    />
                  </div>
                  <label className={`text-xs flex items-center gap-1.5 ${isPec ? 'text-slate-400' : 'text-slate-700'}`}>
                    <input
                      type="checkbox"
                      checked={d.excepcionAutorizada}
                      disabled={isPec}
                      onChange={(e) => setField(c.key, 'excepcionAutorizada', e.target.checked)}
                    />
                    Es una excepción autorizada{isPec ? ' (no permitido en criterios PEC: solo se define en el glosario oficial)' : ''}
                  </label>
                </div>
              );
            })}
          </div>
        )}

        {error && <p className="text-xs text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
            Cancelar
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={sending}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-brand-blue hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Enviar a Calidad</span>
          </button>
        </div>
      </div>
    </div>
  );
};
