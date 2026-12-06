import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Clock, User, Headphones, TrendingUp, Info } from 'lucide-react';

export interface SentimentSegment {
  timestamp: string;
  operatorSentiment: number; // 1 to 5
  customerMood: number; // 1 to 5
  shortSummary: string;
}

interface SentimentHeatmapProps {
  timeline?: SentimentSegment[];
  transcribedText?: string;
}

export const getMoodDetails = (score: number) => {
  switch (score) {
    case 5:
      return { label: 'Muy Satisfecho / Excelente', color: 'bg-emerald-600 hover:bg-emerald-700 text-white', bgLight: 'bg-emerald-50 text-emerald-900 border-emerald-200', desc: 'Agradecido, colaborador y conforme con la gestión' };
    case 4:
      return { label: 'Tranquilo / Cordial', color: 'bg-teal-500 hover:bg-teal-600 text-white', bgLight: 'bg-teal-50 text-teal-900 border-teal-200', desc: 'Receptivo y sigue los pasos de validación' };
    case 3:
      return { label: 'Neutral / Expectante', color: 'bg-slate-300 hover:bg-slate-400 text-slate-800', bgLight: 'bg-slate-50 text-slate-800 border-slate-200', desc: 'Tono escrito neutro, sin emociones marcadas' };
    case 2:
      return { label: 'Impaciente / Insatisfecho', color: 'bg-amber-400 hover:bg-amber-500 text-amber-950', bgLight: 'bg-amber-50 text-amber-900 border-amber-200', desc: 'Tenso, respuestas cortas o quejas por demora' };
    case 1:
    default:
      return { label: 'Muy Enojado / Frustrado', color: 'bg-rose-600 hover:bg-rose-700 text-white', bgLight: 'bg-rose-50 text-rose-900 border-rose-200', desc: 'Exige la baja inmediata o reclama con urgencia' };
  }
};

export const getOperatorDetails = (score: number) => {
  switch (score) {
    case 5:
      return { label: 'Trato Excepcional / Empático', color: 'bg-indigo-600 hover:bg-indigo-700 text-white', bgLight: 'bg-indigo-50 text-indigo-900 border-indigo-200', desc: 'Excelente redacción, empatía y resolución ágil' };
    case 4:
      return { label: 'Cordial / Profesional', color: 'bg-sky-500 hover:bg-sky-600 text-white', bgLight: 'bg-sky-50 text-sky-900 border-sky-200', desc: 'Amable, claro y respetuoso en todo el chat' };
    case 3:
      return { label: 'Estándar / Correcto', color: 'bg-slate-300 hover:bg-slate-400 text-slate-800', bgLight: 'bg-slate-50 text-slate-800 border-slate-200', desc: 'Protocolar y correcto pero con respuestas genéricas' };
    case 2:
      return { label: 'Frío / Desinteresado', color: 'bg-amber-500 hover:bg-amber-600 text-white', bgLight: 'bg-amber-50 text-amber-900 border-amber-200', desc: 'Demoras de SLA o poca predisposición escrita' };
    case 1:
    default:
      return { label: 'Cortante / Maltrato', color: 'bg-rose-600 hover:bg-rose-700 text-white', bgLight: 'bg-rose-50 text-rose-900 border-rose-200', desc: 'Irónico, brusco o incita directamente a la baja' };
  }
};

export const SentimentHeatmap: React.FC<SentimentHeatmapProps> = ({ timeline: propsTimeline, transcribedText }) => {
  const [selectedSegmentIdx, setSelectedSegmentIdx] = useState<number>(0);

  const getFallbackTimeline = (): SentimentSegment[] => {
    if (!transcribedText) {
      return [
        { timestamp: '10:00', operatorSentiment: 4, customerMood: 2, shortSummary: 'El cliente inicia el chat solicitando la baja; el operador saluda cordialmente.' },
        { timestamp: '10:02', operatorSentiment: 4, customerMood: 3, shortSummary: 'Validación de DNI y consulta de motivo de baja.' },
        { timestamp: '10:05', operatorSentiment: 5, customerMood: 4, shortSummary: 'Se ofrece retención dentro de matriz; el cliente acepta continuar.' },
        { timestamp: '10:07', operatorSentiment: 4, customerMood: 5, shortSummary: 'Resumen de acuerdo, entrega de número de gestión y despedida formal.' }
      ];
    }

    const lowercaseText = transcribedText.toLowerCase();
    const hasBaja = lowercaseText.includes('baja') || lowercaseText.includes('cancel');
    const hasDescuento = lowercaseText.includes('descuento') || lowercaseText.includes('50%') || lowercaseText.includes('bonificaci');

    if (hasBaja && hasDescuento) {
      return [
        { timestamp: '00:00', operatorSentiment: 4, customerMood: 2, shortSummary: 'Ingreso al chat por solicitud de baja.' },
        { timestamp: '00:02', operatorSentiment: 4, customerMood: 3, shortSummary: 'Validación de titularidad y relevamiento del motivo.' },
        { timestamp: '00:05', operatorSentiment: 5, customerMood: 4, shortSummary: 'Aplicación de propuesta de retención y aceptación del cliente.' },
        { timestamp: '00:07', operatorSentiment: 4, customerMood: 5, shortSummary: 'Cierre con resumen de gestión y derivación a encuesta.' }
      ];
    }

    return [
      { timestamp: '00:00', operatorSentiment: 4, customerMood: 3, shortSummary: 'Saludo e inicio de conversación en chat.' },
      { timestamp: '00:02', operatorSentiment: 3, customerMood: 2, shortSummary: 'Exposición de consulta o reclamo por parte del suscriptor.' },
      { timestamp: '00:04', operatorSentiment: 4, customerMood: 4, shortSummary: 'Respuesta y gestión en sistema por parte del operador.' },
      { timestamp: '00:06', operatorSentiment: 4, customerMood: 4, shortSummary: 'Confirmación de cierre y despedida.' }
    ];
  };

  const timeline = propsTimeline && propsTimeline.length >= 2 ? propsTimeline : getFallbackTimeline();
  const currentSegment = timeline[selectedSegmentIdx] || timeline[0];

  if (!timeline || timeline.length === 0) return null;

  return (
    <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-900">
            Línea de Sentimiento y Trato en el Chat
          </h3>
          <p className="text-xs text-slate-500">
            Selecciona cada momento de la conversación para evaluar la evolución del ánimo del cliente y el tono escrito del operador.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500 shrink-0">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" /> Crítico (1-2)</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" /> Neutral (3)</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> Positivo (4-5)</span>
        </div>
      </div>

      <div className="border border-slate-200 bg-slate-50/60 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-12 gap-2 text-[11px] font-medium text-slate-500">
          <div className="col-span-3">Interlocutor</div>
          <div className="col-span-9 flex justify-between px-1 font-mono tabular-nums">
            <span>Inicio</span>
            <span>Desarrollo</span>
            <span>Cierre</span>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-2 items-center">
          <div className="col-span-3 flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="text-xs font-semibold text-slate-700 truncate">Ánimo Cliente</span>
          </div>
          <div className="col-span-9 flex gap-1.5 h-10">
            {timeline.map((seg, idx) => {
              const details = getMoodDetails(seg.customerMood);
              const isSelected = selectedSegmentIdx === idx;
              return (
                <button
                  key={`cli-${idx}`}
                  type="button"
                  onClick={() => setSelectedSegmentIdx(idx)}
                  className={`flex-1 rounded-lg ${details.color} transition-all flex items-center justify-center font-mono tabular-nums text-xs font-semibold cursor-pointer ${
                    isSelected ? 'ring-2 ring-brand-blue ring-offset-2' : 'opacity-85 hover:opacity-100'
                  }`}
                  title={`${seg.timestamp} - Cliente: ${details.label}`}
                >
                  <span>{seg.customerMood}/5</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-12 gap-2 items-center">
          <div className="col-span-3 flex items-center gap-2 min-w-0">
            <Headphones className="w-4 h-4 text-brand-blue shrink-0" />
            <span className="text-xs font-semibold text-slate-700 truncate">Trato Operador</span>
          </div>
          <div className="col-span-9 flex gap-1.5 h-10">
            {timeline.map((seg, idx) => {
              const details = getOperatorDetails(seg.operatorSentiment);
              const isSelected = selectedSegmentIdx === idx;
              return (
                <button
                  key={`op-${idx}`}
                  type="button"
                  onClick={() => setSelectedSegmentIdx(idx)}
                  className={`flex-1 rounded-lg ${details.color} transition-all flex items-center justify-center font-mono tabular-nums text-xs font-semibold cursor-pointer ${
                    isSelected ? 'ring-2 ring-brand-blue ring-offset-2' : 'opacity-85 hover:opacity-100'
                  }`}
                  title={`${seg.timestamp} - Operador: ${details.label}`}
                >
                  <span>{seg.operatorSentiment}/5</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={selectedSegmentIdx}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.15 }}
          className="border border-slate-200 bg-white p-5 rounded-xl space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="text-xs font-semibold text-slate-900">
              Segmento {selectedSegmentIdx + 1} de {timeline.length}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>Hora {currentSegment.timestamp}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(() => {
              const details = getMoodDetails(currentSegment.customerMood);
              return (
                <div className={`p-3.5 rounded-lg border space-y-1 ${details.bgLight}`}>
                  <div className="text-[11px] font-semibold opacity-80">Ánimo del Cliente ({currentSegment.customerMood}/5)</div>
                  <div className="text-xs font-bold">{details.label}</div>
                  <div className="text-xs opacity-90">{details.desc}</div>
                </div>
              );
            })()}

            {(() => {
              const details = getOperatorDetails(currentSegment.operatorSentiment);
              return (
                <div className={`p-3.5 rounded-lg border space-y-1 ${details.bgLight}`}>
                  <div className="text-[11px] font-semibold opacity-80">Trato del Operador ({currentSegment.operatorSentiment}/5)</div>
                  <div className="text-xs font-bold">{details.label}</div>
                  <div className="text-xs opacity-90">{details.desc}</div>
                </div>
              );
            })()}
          </div>

          <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
            <Info className="w-4 h-4 text-brand-blue shrink-0 mt-0.5" />
            <div>
              <strong className="text-slate-900">Descripción del momento: </strong>
              {currentSegment.shortSummary}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center gap-2 bg-slate-50 text-slate-600 border border-slate-200 p-3 rounded-lg text-xs">
        <TrendingUp className="w-4 h-4 text-brand-blue shrink-0" />
        <span>
          Evaluación secuencial basada en la redacción, tiempos de respuesta y receptividad en cada intercambio del chat.
        </span>
      </div>
    </div>
  );
};
