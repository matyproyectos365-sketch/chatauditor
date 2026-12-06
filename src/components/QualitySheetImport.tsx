import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Loader2, Play, RotateCcw, Upload } from 'lucide-react';
import { apiFetch } from '../lib/apiFetch';

interface ImportRow {
  id: string;
  rowNumber: number;
  fileName: string;
  link: string | null;
  hasTranscript: boolean;
  meta: Record<string, string>;
  estado: 'pendiente' | 'procesando' | 'procesado' | 'sin_chat' | 'error';
  error: string | null;
  warnings: string[];
}

interface ImportState {
  summary: Record<string, number>;
  job: { running: boolean; done: number; total: number; by: string };
  botmakerConfigured: boolean;
  aiConfigured: boolean;
  rows: ImportRow[];
}

interface UploadResult {
  fileName: string;
  totalDataRows: number;
  imported: number;
  alreadyImported: { rowNumber: number; link: string }[];
  rejected: { rowNumber: number; error: string }[];
  rowsWithWarnings: { rowNumber: number; warnings: string[] }[];
  unmappedColumns: string[];
  missingCriteria: string[];
  withTranscript: number;
}

const ESTADO_LABELS: Record<ImportRow['estado'], string> = {
  pendiente: 'Pendiente',
  procesando: 'Procesando',
  procesado: 'Procesada',
  sin_chat: 'Sin chat',
  error: 'Error'
};

async function readJson(res: Response) {
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Error ${res.status}`);
  return data;
}

const toBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/**
 * Subir la planilla de auditorías de Calidad (una fila por chat, con el link de
 * Botmaker y el resultado de cada criterio). Cada fila se audita con la IA y se
 * compara con Calidad: alimenta la calibración, el banco de pruebas y las
 * correcciones por criterio (que siguen requiriendo aprobación).
 */
export const QualitySheetImport: React.FC<{ canTrain: boolean; onProcessed?: () => void }> = ({ canTrain, onProcessed }) => {
  const [state, setState] = useState<ImportState | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      setState(await readJson(await apiFetch('/api/learning/imports?limit=200')));
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el estado de las importaciones.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Mientras procesa, refresca cada 5 s; al terminar avisa al panel para recargar.
  useEffect(() => {
    if (!state?.job.running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        onProcessed?.();
      }
      return;
    }
    wasRunning.current = true;
    const t = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(t);
  }, [state?.job.running, load, onProcessed]);

  const upload = async (file: File) => {
    setError(null);
    setNotice(null);
    setResult(null);
    if (file.size > 15 * 1024 * 1024) {
      setError('El archivo supera los 15 MB.');
      return;
    }
    setBusy('upload');
    try {
      const dataBase64 = toBase64(await file.arrayBuffer());
      const data = await readJson(
        await apiFetch('/api/learning/imports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: file.name, dataBase64 })
        })
      );
      setResult(data);
      await load();
      onProcessed?.(); // el perfil de Calidad cambia apenas se sube la planilla
    } catch (err: any) {
      setError(err?.message || 'No se pudo subir la planilla.');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const process = async (reintentar: boolean) => {
    setError(null);
    setNotice(null);
    setBusy(reintentar ? 'retry' : 'process');
    try {
      const data = await readJson(
        await apiFetch('/api/learning/imports/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ max: 20, reintentar })
        })
      );
      setNotice(data.message || `Procesando ${data.job?.total ?? 0} filas: cada una se audita con la IA y se compara con Calidad.`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'No se pudo iniciar el proceso.');
    } finally {
      setBusy(null);
    }
  };

  const s = state?.summary || {};
  const pending = s.pendiente || 0;
  const failed = (s.sin_chat || 0) + (s.error || 0);
  const problemRows = (state?.rows || []).filter((r) => r.estado === 'error' || r.estado === 'sin_chat').slice(0, 15);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Importar auditorías de Calidad (Excel)
        </h3>
        {canTrain && (
          <div className="flex items-center gap-3 flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue cursor-pointer disabled:opacity-50"
            >
              {busy === 'upload' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Subir planilla
            </button>
            <button
              type="button"
              disabled={busy !== null || pending === 0 || Boolean(state?.job.running)}
              onClick={() => void process(false)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" /> Procesar 20 pendientes
            </button>
            {failed > 0 && (
              <button
                type="button"
                disabled={busy !== null || Boolean(state?.job.running)}
                onClick={() => void process(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reintentar las que fallaron
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        La planilla de respuestas del formulario de Calidad: una fila por chat con el link de Botmaker y el resultado de cada
        criterio (y su observación). Cada fila se audita con la IA y se compara con lo que decidió Calidad. Eso alimenta la
        calibración y el banco de pruebas, y las diferencias quedan como correcciones pendientes de aprobación. Acepta .xlsx o
        .csv. Si la planilla trae una columna "Chat" con el texto de la conversación, no hace falta Botmaker.
      </p>

      {state && (
        <p className="text-xs text-slate-700">
          {pending} pendientes · {s.procesado || 0} procesadas · {s.sin_chat || 0} sin chat · {s.error || 0} con error
          {state.job.running ? ` · procesando ${state.job.done} de ${state.job.total}…` : ''}
        </p>
      )}
      {state && (!state.aiConfigured || !state.botmakerConfigured) && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
          {!state.aiConfigured && 'La IA no está configurada (GEMINI_API_KEY): las filas quedan pendientes hasta que lo esté. '}
          {!state.botmakerConfigured &&
            'Botmaker no está configurado (BOTMAKER_ACCESS_TOKEN): sin eso no se puede traer el chat desde el link, salvo que la planilla tenga la columna "Chat".'}
        </p>
      )}
      {error && <p className="text-xs text-rose-700">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}

      {result && (
        <div className="text-xs border border-slate-200 rounded-lg p-3 space-y-1.5 bg-slate-50/60">
          <p className="font-semibold text-slate-800">
            {result.fileName}: {result.imported} de {result.totalDataRows} filas importadas
            {result.withTranscript ? ` (${result.withTranscript} con el texto del chat)` : ''}.
          </p>
          {result.alreadyImported.length > 0 && (
            <p className="text-slate-600">
              {result.alreadyImported.length} ya estaban importadas (mismo link): filas {result.alreadyImported.map((d) => d.rowNumber).join(', ')}.
            </p>
          )}
          {result.rejected.length > 0 && (
            <div>
              <p className="text-rose-700 font-semibold">
                {result.rejected.length === 1 ? '1 fila no se pudo usar:' : `${result.rejected.length} filas no se pudieron usar:`}
              </p>
              <ul className="list-disc pl-5 text-rose-700">
                {result.rejected.slice(0, 20).map((r) => (
                  <li key={r.rowNumber}>
                    Fila {r.rowNumber}: {r.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.rowsWithWarnings.length > 0 && (
            <div>
              <p className="text-amber-800 font-semibold">
                {result.rowsWithWarnings.length === 1 ? '1 fila' : `${result.rowsWithWarnings.length} filas`} con criterios que no se pudieron leer:
              </p>
              <ul className="list-disc pl-5 text-amber-800">
                {result.rowsWithWarnings.slice(0, 10).map((r) => (
                  <li key={r.rowNumber}>
                    Fila {r.rowNumber}: {r.warnings.join(' ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.missingCriteria.length > 0 && (
            <p className="text-amber-800">Criterios que no están en la planilla (no se comparan): {result.missingCriteria.join(', ')}.</p>
          )}
          {result.unmappedColumns.length > 0 && (
            <p className="text-slate-500">Columnas que no se usaron: {result.unmappedColumns.join(', ')}.</p>
          )}
        </div>
      )}

      {problemRows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-2 font-medium">Fila</th>
                <th className="py-1 pr-2 font-medium">Operador</th>
                <th className="py-1 pr-2 font-medium">Estado</th>
                <th className="py-1 font-medium">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {problemRows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="py-1 pr-2 font-mono">{r.rowNumber}</td>
                  <td className="py-1 pr-2">{r.meta.operador || '—'}</td>
                  <td className="py-1 pr-2">{ESTADO_LABELS[r.estado]}</td>
                  <td className="py-1 text-slate-600">{r.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
