import React, { useEffect, useState } from 'react';
import {
  Database,
  RefreshCw,
  CheckCircle2,
  Clock,
  FileJson,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertCircle
} from 'lucide-react';
import { ExternalSystemsContext, IntegrationConnectorStatus } from '../types';
import { apiFetch } from '../lib/apiFetch';

interface ConnectorFetchReport {
  id: 'botmaker' | 'crm1' | 'crm2';
  name: string;
  status: 'connected' | 'pending_credentials' | 'skipped' | 'error';
  message: string;
}

interface SystemIntegrationsPanelProps {
  dniCliente: string;
  linkConversacion: string;
  externalContext: ExternalSystemsContext | null;
  onExternalContextChange: (ctx: ExternalSystemsContext | null) => void;
  autoFetchEnabled: boolean;
  onAutoFetchChange: (enabled: boolean) => void;
}

const SAMPLE_MULTI_SYSTEM_CONTEXT: ExternalSystemsContext = {
  fetchedAt: '2026-11-16T10:30:00Z',
  botmaker: {
    sessionId: 'WC-771204',
    channel: 'Webchat',
    operatorName: 'Bot - Romano Julian',
    firstResponseSeconds: 300,
    avgResponseSeconds: 265,
    closedByInactivity: false,
    tags: ['solicitud_baja', 'diario_digital']
  },
  crm1: {
    systemName: 'CRM Gestión (Suscriptores)',
    dniCliente: '00881234',
    accountStatus: 'Activa',
    subscriptionPlan: 'Clarín Digital Full',
    ctrNumber: '',
    typification: 'Sin tipificación de motivo real de baja',
    openClaims: ['Reclamo #REC-9012: Doble débito octubre pendiente de ajuste'],
    lastNotes: 'Operador cargó baja directa sin número de gestión CTR.'
  },
  crm2: {
    systemName: 'CRM Facturación y Retención',
    dniCliente: '00881234',
    billingCycleDay: 10,
    currentMonthlyPrice: 9800,
    hasRejectedDebit: true,
    paymentMethod: 'Débito Automático CBU',
    appliedRetentionOffer: '20% x 3 meses (rechazada)',
    eligibleMaxDiscount: '50% x 6 meses ($4.900)'
  }
};

export const SystemIntegrationsPanel: React.FC<SystemIntegrationsPanelProps> = ({
  dniCliente,
  linkConversacion,
  externalContext,
  onExternalContextChange,
  autoFetchEnabled,
  onAutoFetchChange
}) => {
  const [connectors, setConnectors] = useState<IntegrationConnectorStatus[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [reports, setReports] = useState<ConnectorFetchReport[]>([]);
  const [jsonInput, setJsonInput] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [selectedSources, setSelectedSources] = useState({
    botmaker: true,
    crm1: true,
    crm2: true
  });

  useEffect(() => {
    let active = true;
    apiFetch('/api/integrations/status')
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return null;
        return res.json();
      })
      .then((data) => {
        if (active && data?.connectors) {
          setConnectors(data.connectors);
        }
      })
      .catch(() => {
        // Silent fallback if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const configuredCount = connectors.filter((c) => c.configured).length;
  const hasLoadedContext = Boolean(
    externalContext &&
      (externalContext.botmaker || externalContext.crm1 || externalContext.crm2)
  );

  const handleFetchFromApis = async () => {
    setIsFetching(true);
    setJsonError(null);
    try {
      const res = await apiFetch('/api/integrations/fetch-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dniCliente,
          linkConversacion,
          sources: selectedSources
        })
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!res.ok || !data) {
        throw new Error(data?.error || 'Error al consultar APIs externas.');
      }
      if (Array.isArray(data.reports)) {
        setReports(data.reports);
      }
      if (data.context && (data.context.botmaker || data.context.crm1 || data.context.crm2)) {
        onExternalContextChange(data.context);
      }
      setIsExpanded(true);
    } catch (err: any) {
      setJsonError(err?.message || 'Error al consultar conectores del servidor.');
    } finally {
      setIsFetching(false);
    }
  };

  const handleJsonFileUpload = async (file: File | null) => {
    if (!file) return;
    setJsonError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExternalSystemsContext;
      if (!parsed.botmaker && !parsed.crm1 && !parsed.crm2) {
        throw new Error('El JSON debe incluir al menos una clave: "botmaker", "crm1" o "crm2".');
      }
      onExternalContextChange(parsed);
      setJsonInput(JSON.stringify(parsed, null, 2));
      setIsExpanded(true);
    } catch (err: any) {
      setJsonError(err?.message || 'Archivo JSON inválido.');
    }
  };

  const handleApplyJsonPaste = () => {
    setJsonError(null);
    if (!jsonInput.trim()) return;
    try {
      const parsed = JSON.parse(jsonInput) as ExternalSystemsContext;
      if (!parsed.botmaker && !parsed.crm1 && !parsed.crm2) {
        throw new Error('El JSON debe contener "botmaker", "crm1" o "crm2".');
      }
      onExternalContextChange(parsed);
    } catch (err: any) {
      setJsonError(err?.message || 'Formato JSON inválido.');
    }
  };

  const handleLoadSampleContext = () => {
    setJsonError(null);
    onExternalContextChange(SAMPLE_MULTI_SYSTEM_CONTEXT);
    setJsonInput(JSON.stringify(SAMPLE_MULTI_SYSTEM_CONTEXT, null, 2));
  };

  const handleClearContext = () => {
    onExternalContextChange(null);
    setJsonInput('');
    setReports([]);
    setJsonError(null);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-3 text-left cursor-pointer"
        >
          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-brand-blue">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-slate-900">
                Integraciones de Sistemas (Botmaker + 2 CRMs)
              </h2>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {configuredCount}/3 conectores activos en servidor
              </span>
              {hasLoadedContext && (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-xs font-semibold text-emerald-700">
                    Contexto cargado para cruce 360°
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Cruza el diálogo del chat/PDF contra tiempos SLA de Botmaker, tickets CTR en CRM 1 y facturación/retención en CRM 2.
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleFetchFromApis}
            disabled={isFetching}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>{isFetching ? 'Consultando...' : 'Consultar APIs'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-2 text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            aria-label={isExpanded ? 'Contraer integraciones' : 'Expandir integraciones'}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-6 pb-6 pt-4 border-t border-slate-200 space-y-5 bg-slate-50/40">
          {/* Connector Status Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {connectors.map((conn) => {
              const isSelected = selectedSources[conn.id];
              const hasData = Boolean(externalContext?.[conn.id]);
              return (
                <div
                  key={conn.id}
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) =>
                          setSelectedSources({
                            ...selectedSources,
                            [conn.id]: e.target.checked
                          })
                        }
                        className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
                      />
                      <span className="text-xs font-bold text-slate-900">{conn.name}</span>
                    </label>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">{conn.role}</p>

                  <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    {conn.configured ? (
                      <span className="flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Conectado en servidor
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 font-medium text-amber-700">
                        <Clock className="w-3.5 h-3.5" />
                        En espera de .env en servidor
                      </span>
                    )}
                    {hasData && (
                      <span className="font-mono font-semibold text-brand-blue">Datos listos</span>
                    )}
                  </div>

                  <div className="text-[10px] font-mono text-slate-400 truncate">
                    Vars: {conn.envVars.join(' · ')}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Fetch Reports */}
          {reports.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-slate-800">
                Resultado de consulta al servidor
              </div>
              <div className="space-y-1">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs py-1 border-b border-slate-100 last:border-b-0"
                  >
                    <span className="font-medium text-slate-700">{rep.name}</span>
                    <span
                      className={
                        rep.status === 'connected'
                          ? 'text-emerald-700 font-medium'
                          : rep.status === 'error'
                            ? 'text-rose-700 font-medium'
                            : 'text-slate-500'
                      }
                    >
                      {rep.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Auto-fetch toggle + JSON Import Fallback / Preview */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFetchEnabled}
                  onChange={(e) => onAutoFetchChange(e.target.checked)}
                  className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
                />
                <span>Consultar automáticamente conectores configurados al auditar</span>
              </label>

              <div className="flex items-center gap-2 flex-wrap">
                <label className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                  <FileJson className="w-3.5 h-3.5 text-brand-blue" />
                  <span>Importar JSON Botmaker/CRM</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => handleJsonFileUpload(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleLoadSampleContext}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-brand-blue border border-blue-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cargar ejemplo 360°
                </button>

                {hasLoadedContext && (
                  <button
                    type="button"
                    onClick={handleClearContext}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpiar contexto</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <textarea
                rows={4}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='Opcional: pega aquí el JSON unificado de { "botmaker": {...}, "crm1": {...}, "crm2": {...} } para auditar el cruce completo antes de conectar las APIs productivas.'
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
              />
              <div className="flex items-center justify-between gap-2">
                {jsonError ? (
                  <div className="flex items-center gap-1.5 text-xs text-rose-700 font-medium">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{jsonError}</span>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Las credenciales productivas se leen únicamente desde variables de entorno del servidor (.env).
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleApplyJsonPaste}
                  disabled={!jsonInput.trim()}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  Aplicar JSON al análisis
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
