import {
  ChatAudit,
  BinaryStatus,
  RelatedManagementStatus,
  AuditCriterion,
  YesNoStatus,
  ChurnRiskLevel
} from '../types';

export interface AuditMetricsSummary {
  slaOk: boolean;
  errorNoCriticoRate: number; // 0-100
  profesionalismoRate: number; // 0-100
  procesosProductoRate: number; // 0-100
  sistemasRate: number; // 0-100
}

export interface MonthlyChurnOverride {
  clientesEnElMes: number;
  clientesPerdidosMes: number;
}

export interface MonthlyChurnStats {
  monthKey: string;
  clientesEnElMes: number;
  clientesPerdidosMes: number;
  churnRatePct: number;
  hasOverride: boolean;
}

export interface StoredAuditSummary {
  id: string;
  updatedAt: string;
  operadorAuditado: string;
  fechaConversacion: string;
  horaConversacion: string;
  canalAuditado: string;
  motivoAuditoria: string;
  empresaAuditora: string;
  auditor: string;
  dniCliente: string;
  linkConversacion: string;
  overallScore: number;
  tuvoCritico?: YesNoStatus;
  figuraEnSistemas?: YesNoStatus;
  riesgoChurn?: ChurnRiskLevel;
  clientePerdido?: boolean;
  clientesEnElMes?: number;
  clientesPerdidosMes?: number;
  churnRatePct?: number;
  errorCritico: {
    resolucion: AuditCriterion<BinaryStatus>;
    registroEnSistemas: AuditCriterion<BinaryStatus>;
    gestionRelacionada: AuditCriterion<RelatedManagementStatus>;
  };
  metricsSummary?: AuditMetricsSummary;
  fullAudit?: ChatAudit;
  /** La base devolvió esta auditoría sin el texto del chat (para no cargar de más); se trae completa al abrirla. */
  transcriptOmitted?: boolean;
}

const STORAGE_KEY = 'bo_chat_full_audits_v1';
const CHURN_OVERRIDES_KEY = 'bo_monthly_churn_overrides_v1';

const pctFromStatuses = (statuses: string[]): number => {
  const valid = statuses.filter((s) => s !== 'N/A');
  if (valid.length === 0) return 100;
  const okCount = valid.filter((s) => s === 'Correcto').length;
  return Math.round((okCount / valid.length) * 100);
};

export function computeMetricsSummary(audit: ChatAudit): AuditMetricsSummary {
  const slaOk = audit.errorNoCritico?.sla?.status === 'Correcto';
  const errorNoCriticoRate = pctFromStatuses([
    audit.errorNoCritico?.saludoInicial?.status || 'Correcto',
    audit.errorNoCritico?.resumen?.status || 'Correcto',
    audit.errorNoCritico?.despedida?.status || 'Correcto',
    audit.errorNoCritico?.sla?.status || 'Correcto'
  ]);
  const profesionalismoRate = pctFromStatuses([
    audit.profesionalismo?.predisposicion?.status || 'Correcto',
    audit.profesionalismo?.manejoDeTransaccion?.status || 'Correcto',
    audit.profesionalismo?.maltratoAlCliente?.status || 'Correcto',
    audit.profesionalismo?.cordialidad?.status || 'Correcto',
    audit.profesionalismo?.ortografia?.status || 'Correcto',
    audit.profesionalismo?.incitaALaBaja?.status || 'Correcto'
  ]);
  const procesosProductoRate = pctFromStatuses([
    audit.conocimientoProcesos?.informacionPlazosFacturacion?.status || 'Correcto',
    audit.conocimientoProcesos?.gestionDeRetencion?.status || 'Correcto',
    audit.conocimientoProcesos?.gestionDeResolucion?.status || 'Correcto',
    audit.conocimientoProducto?.informacionDeProducto?.status || 'Correcto',
    audit.conocimientoProducto?.precioDeProducto?.status || 'Correcto'
  ]);
  const sistemasRate = pctFromStatuses([
    audit.conocimientoSistemas?.webcall?.status || 'Correcto',
    audit.conocimientoSistemas?.crm?.status || 'Correcto',
    audit.conocimientoSistemas?.whatsapp?.status || 'Correcto',
    audit.conocimientoSistemas?.intranet?.status || 'Correcto'
  ]);

  return {
    slaOk,
    errorNoCriticoRate,
    profesionalismoRate,
    procesosProductoRate,
    sistemasRate
  };
}

export function resolveAuditMetrics(entry: StoredAuditSummary): AuditMetricsSummary {
  if (entry.fullAudit) {
    return computeMetricsSummary(entry.fullAudit);
  }
  if (entry.metricsSummary) {
    return entry.metricsSummary;
  }
  const basePct = Math.round(Math.min(100, Math.max(0, entry.overallScore * 100)));
  return {
    slaOk: basePct >= 80,
    errorNoCriticoRate: basePct,
    profesionalismoRate: Math.min(100, basePct + 5),
    procesosProductoRate: basePct,
    sistemasRate: 100
  };
}

export const DEFAULT_STORED_AUDITS: StoredAuditSummary[] = [
  {
    id: 'seed-1',
    updatedAt: '2026-11-12T10:15:00Z',
    operadorAuditado: 'Bot - Romano Julian',
    fechaConversacion: '2026-11-12',
    horaConversacion: '14:10',
    canalAuditado: 'Webchat',
    motivoAuditoria: 'Frecuencia',
    empresaAuditora: 'Activo',
    auditor: 'Dono Carolina (Calidad)',
    dniCliente: '00881234',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WC-771204',
    overallScore: 0.64,
    tuvoCritico: 'Sí',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Baja Confirmada',
    clientePerdido: true,
    errorCritico: {
      resolucion: {
        status: 'Incorrecto',
        observacion: 'El operador procesó la baja sin agotar la matriz de retención (solo ofreció 20% cuando correspondía hasta 50% por 6 meses).'
      },
      registroEnSistemas: {
        status: 'Incorrecto',
        observacion: 'No informó el número de gestión CTR-XXXXX al cliente ni confirmó la tipificación del motivo real de baja.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'No se registraban reclamos ni gestiones relacionadas activas en la cuenta.'
      }
    },
    metricsSummary: {
      slaOk: false,
      errorNoCriticoRate: 50,
      profesionalismoRate: 67,
      procesosProductoRate: 60,
      sistemasRate: 75
    }
  },
  {
    id: 'seed-2',
    updatedAt: '2026-11-11T16:40:00Z',
    operadorAuditado: 'Bot - Fidalgo Yamila Ayelen',
    fechaConversacion: '2026-11-11',
    horaConversacion: '11:25',
    canalAuditado: 'WhatsApp IN',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Agea',
    auditor: 'Calidad Agea',
    dniCliente: '00991044',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-612093',
    overallScore: 0.72,
    tuvoCritico: 'Sí',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Alto',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Aplicó correctamente la bonificación de retención solicitada por el suscriptor.'
      },
      registroEnSistemas: {
        status: 'Incorrecto',
        observacion: 'Entregó un formato de gestión inválido sin prefijo CTR y no dejó constancia de la fecha de vigencia en el resumen.'
      },
      gestionRelacionada: {
        status: 'Incorrecto',
        observacion: 'El cliente tenía un débito rechazado pendiente y el operador omitió ofrecer el cambio de medio de pago a tarjeta de crédito.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 75,
      profesionalismoRate: 83,
      procesosProductoRate: 80,
      sistemasRate: 75
    }
  },
  {
    id: 'seed-3',
    updatedAt: '2026-11-10T09:20:00Z',
    operadorAuditado: 'Bot - Alvarez Velasco Francesca Pamela',
    fechaConversacion: '2026-11-10',
    horaConversacion: '16:30',
    canalAuditado: 'WhatsApp OUT',
    motivoAuditoria: 'Remonitoreo Calidad',
    empresaAuditora: 'Agea',
    auditor: 'Cifre Belén (Líder)',
    dniCliente: '00112099',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-553901',
    overallScore: 0.69,
    tuvoCritico: 'Sí',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Alto',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Incorrecto',
        observacion: 'Ofreció un 65% de descuento vitalicio fuera de la matriz autorizada (máximo 50% por 6 meses), generando promesa incumplible.'
      },
      registroEnSistemas: {
        status: 'Incorrecto',
        observacion: 'Cerró la conversación sin generar ni comunicar el código de gestión CTR en el sistema.'
      },
      gestionRelacionada: {
        status: 'Incorrecto',
        observacion: 'Detectó un rechazo de débito previo en la cuenta pero no resolvió la actualización del medio de pago a futuro.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 75,
      profesionalismoRate: 100,
      procesosProductoRate: 60,
      sistemasRate: 75
    }
  },
  {
    id: 'seed-4',
    updatedAt: '2026-11-09T13:05:00Z',
    operadorAuditado: 'Bot - Centofanti Matias',
    fechaConversacion: '2026-11-09',
    horaConversacion: '10:02',
    canalAuditado: 'WhatsApp IN',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Agea',
    auditor: 'Calidad Agea',
    dniCliente: '00567890',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-904812',
    overallScore: 0.96,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Bajo',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Retuvo al cliente dentro de la matriz (50% por 6 meses) resolviendo la consulta en el primer contacto.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Informó el número de gestión CTR-48210 y detalló la fecha de impacto en factura.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'Sin gestiones paralelas pendientes.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 100,
      profesionalismoRate: 100,
      procesosProductoRate: 100,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-5',
    updatedAt: '2026-11-08T18:10:00Z',
    operadorAuditado: 'Bot - Chaparro Nicolas',
    fechaConversacion: '2026-11-08',
    horaConversacion: '17:45',
    canalAuditado: 'Instagram',
    motivoAuditoria: 'Frecuencia',
    empresaAuditora: 'Activo',
    auditor: 'Reidel Ailen (Líder)',
    dniCliente: '00129384',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/IG-331088',
    overallScore: 0.71,
    tuvoCritico: 'Sí',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Alto',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Incorrecto',
        observacion: 'Derivó al cliente a comunicarse por teléfono en lugar de resolver la solicitud de baja directamente por el canal BO.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Registró el contacto en CRM con número de gestión.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'No aplicaba gestión relacionada.'
      }
    },
    metricsSummary: {
      slaOk: false,
      errorNoCriticoRate: 50,
      profesionalismoRate: 83,
      procesosProductoRate: 60,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-6',
    updatedAt: '2026-11-07T12:00:00Z',
    operadorAuditado: 'Bot - Raso Melisa',
    fechaConversacion: '2026-11-07',
    horaConversacion: '09:30',
    canalAuditado: 'WhatsApp WAme',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Agea',
    auditor: 'Fourtane Sheila (Líder)',
    dniCliente: '00002938',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-219044',
    overallScore: 0.94,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Bajo',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Resolución completa respetando la política de retención y plazos de facturación.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Código CTR informado correctamente antes del cierre.'
      },
      gestionRelacionada: {
        status: 'Correcto',
        observacion: 'Verificó un reclamo abierto de entrega y confirmó su estado al suscriptor.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 100,
      profesionalismoRate: 100,
      procesosProductoRate: 80,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-7',
    updatedAt: '2026-11-06T15:20:00Z',
    operadorAuditado: 'Bot - Centofanti Matias',
    fechaConversacion: '2026-11-06',
    horaConversacion: '11:40',
    canalAuditado: 'WhatsApp WAme',
    motivoAuditoria: 'Frecuencia',
    empresaAuditora: 'Agea',
    auditor: 'Calidad Agea',
    dniCliente: '00441002',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-882310',
    overallScore: 0.90,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Medio',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Aplicó retención del 40% por 6 meses correctamente.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'CTR informado en cierre.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'Sin gestiones relacionadas.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 75,
      profesionalismoRate: 100,
      procesosProductoRate: 100,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-8',
    updatedAt: '2026-11-05T11:10:00Z',
    operadorAuditado: 'Bot - Alvarez Velasco Francesca Pamela',
    fechaConversacion: '2026-11-05',
    horaConversacion: '13:15',
    canalAuditado: 'Facebook y FB Messenger',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Agea',
    auditor: 'Cifre Belén (Líder)',
    dniCliente: '00229183',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/FB-192831',
    overallScore: 0.95,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Bajo',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Gestión ejecutada según política de retención vigente.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Registro completo en CRM y WhatsApp.'
      },
      gestionRelacionada: {
        status: 'Correcto',
        observacion: 'Actualizó domicilio de facturación solicitado.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 100,
      profesionalismoRate: 100,
      procesosProductoRate: 100,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-9',
    updatedAt: '2026-11-04T17:00:00Z',
    operadorAuditado: 'Bot - Romano Julian',
    fechaConversacion: '2026-11-04',
    horaConversacion: '15:50',
    canalAuditado: 'Webchat',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Activo',
    auditor: 'Dono Carolina (Calidad)',
    dniCliente: '00884120',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WC-700192',
    overallScore: 0.86,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Medio',
    clientePerdido: false,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Retención exitosa respetando el tope permitido.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Tipificación y CTR correctos.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'No aplica.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 75,
      profesionalismoRate: 83,
      procesosProductoRate: 80,
      sistemasRate: 100
    }
  },
  {
    id: 'seed-10',
    updatedAt: '2026-11-03T10:45:00Z',
    operadorAuditado: 'Bot - Raso Melisa',
    fechaConversacion: '2026-11-03',
    horaConversacion: '10:20',
    canalAuditado: 'WhatsApp IN',
    motivoAuditoria: 'Muestra calidad',
    empresaAuditora: 'Agea',
    auditor: 'Fourtane Sheila (Líder)',
    dniCliente: '00778219',
    linkConversacion: 'https://bo-chats.agea.com.ar/session/WA-189203',
    overallScore: 0.91,
    tuvoCritico: 'No',
    figuraEnSistemas: 'Sí',
    riesgoChurn: 'Baja Confirmada',
    clientePerdido: true,
    errorCritico: {
      resolucion: {
        status: 'Correcto',
        observacion: 'Baja procesada conforme a protocolo tras ofrecer alternativa.'
      },
      registroEnSistemas: {
        status: 'Correcto',
        observacion: 'Número de gestión CTR informado correctamente.'
      },
      gestionRelacionada: {
        status: 'N/A',
        observacion: 'Sin gestiones adicionales.'
      }
    },
    metricsSummary: {
      slaOk: true,
      errorNoCriticoRate: 100,
      profesionalismoRate: 83,
      procesosProductoRate: 100,
      sistemasRate: 100
    }
  }
];

// Copia en memoria: es la fuente de verdad mientras la página está abierta. localStorage
// es solo un caché y tiene un límite (~5 MB): cuando se llenaba, las auditorías nuevas no se
// guardaban y los tableros (Ranking, Errores Críticos, Tendencias) quedaban desactualizados.
let memoryAudits: StoredAuditSummary[] | null = null;

/** Versión liviana para localStorage: sin el texto del chat (la base tiene la completa). */
function slimForCache(entry: StoredAuditSummary): StoredAuditSummary {
  if (!entry.fullAudit || !entry.fullAudit.transcribedText) return entry;
  return { ...entry, transcriptOmitted: true, fullAudit: { ...entry.fullAudit, transcribedText: '' } };
}

/** Guarda la lista en localStorage; si no entra, prueba sin los textos de chat. Devuelve si pudo. */
export function writeAuditsCache(list: StoredAuditSummary[], storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    // Probablemente se llenó el espacio del navegador.
  }
  // Si ni así entra, se guardan las más recientes que entren (la base tiene todas).
  let slim = list.map(slimForCache);
  while (slim.length > 0) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(slim));
      return slim.length === list.length;
    } catch {
      slim = slim.slice(0, Math.floor(slim.length / 2));
    }
  }
  console.error('No entra la lista de auditorías en el caché del navegador.');
  return false;
}

export function loadStoredAudits(): StoredAuditSummary[] {
  if (memoryAudits) return memoryAudits;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Una lista vacía guardada a propósito (la base no tiene auditorías) se respeta:
      // no se muestran los datos de ejemplo como si fueran reales.
      if (Array.isArray(parsed)) {
        memoryAudits = parsed;
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error loading stored audits:', err);
  }
  return DEFAULT_STORED_AUDITS;
}

/** Solo para pruebas: olvida la copia en memoria. */
export function __resetAuditMemoryForTests(): void {
  memoryAudits = null;
}

/** Hash corto y estable (FNV-1a 32 bits) para distinguir chats. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/**
 * Identificador de la auditoría en el Ranking y en la base. Antes era solo
 * operador|fecha|hora|dni: sin DNI, dos chats distintos del mismo operador, el mismo día y a
 * la misma hora (por ejemplo la hora por defecto del formulario) se pisaban y quedaba uno solo.
 * Sin DNI se agrega un hash del link o del chat. Con DNI queda igual que antes.
 */
export function auditEntryId(
  audit: Pick<ChatAudit, 'operadorAuditado' | 'fechaConversacion' | 'horaConversacion' | 'dniCliente'> &
    Partial<Pick<ChatAudit, 'linkConversacion' | 'transcribedText'>>
): string {
  const base = `${audit.operadorAuditado}|${audit.fechaConversacion}|${audit.horaConversacion}|${audit.dniCliente || 'sin-dni'}`;
  if (audit.dniCliente) return base;
  const link = String(audit.linkConversacion || '').trim();
  const chat = String(audit.transcribedText || '').replace(/\s+/g, ' ').trim();
  const source = link || chat;
  return source ? `${base}|${shortHash(source)}` : base;
}

export function deriveTuvoCritico(audit: Pick<ChatAudit, 'errorCritico' | 'profesionalismo' | 'tuvoCritico'>): YesNoStatus {
  if (audit.tuvoCritico === 'Sí' || audit.tuvoCritico === 'No') {
    return audit.tuvoCritico;
  }
  const hasPec =
    audit.errorCritico?.resolucion?.status === 'Incorrecto' ||
    audit.errorCritico?.registroEnSistemas?.status === 'Incorrecto' ||
    audit.errorCritico?.gestionRelacionada?.status === 'Incorrecto' ||
    audit.profesionalismo?.maltratoAlCliente?.status === 'Incorrecto';
  return hasPec ? 'Sí' : 'No';
}

export function loadMonthlyChurnOverrides(): Record<string, MonthlyChurnOverride> {
  try {
    const raw = localStorage.getItem(CHURN_OVERRIDES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error loading monthly churn overrides:', err);
  }
  return {};
}

export function saveMonthlyChurnOverride(
  monthKey: string,
  clientesEnElMes: number,
  clientesPerdidosMes: number
): Record<string, MonthlyChurnOverride> {
  const existing = loadMonthlyChurnOverrides();
  const safeTotal = Math.max(0, Math.round(Number(clientesEnElMes) || 0));
  const safeLost = Math.max(0, Math.round(Number(clientesPerdidosMes) || 0));
  const updated = {
    ...existing,
    [monthKey]: {
      clientesEnElMes: safeTotal,
      clientesPerdidosMes: safeLost
    }
  };
  try {
    localStorage.setItem(CHURN_OVERRIDES_KEY, JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('auditia:churn-override-updated', {
          detail: {
            monthKey,
            clientesEnElMes: safeTotal,
            clientesPerdidosMes: safeLost
          }
        })
      );
    }
  } catch (err) {
    console.error('Error saving monthly churn overrides:', err);
  }
  return updated;
}

export function replaceMonthlyChurnOverridesCache(
  overrides: Record<string, MonthlyChurnOverride>
): Record<string, MonthlyChurnOverride> {
  const safe: Record<string, MonthlyChurnOverride> =
    overrides && typeof overrides === 'object' ? overrides : {};
  try {
    localStorage.setItem(CHURN_OVERRIDES_KEY, JSON.stringify(safe));
  } catch (err) {
    console.error('Error replacing monthly churn overrides cache:', err);
  }
  return safe;
}

export function computeMonthlyChurnStats(
  audits: StoredAuditSummary[],
  monthKey: string
): MonthlyChurnStats {
  const overrides = loadMonthlyChurnOverrides();
  const override = overrides[monthKey];

  const monthAudits = audits.filter((a) => (a.fechaConversacion || '').slice(0, 7) === monthKey);
  const derivedTotal = monthAudits.length;
  const derivedLost = monthAudits.filter(
    (a) => Boolean(a.clientePerdido) || a.riesgoChurn === 'Baja Confirmada'
  ).length;

  const clientesEnElMes = override ? override.clientesEnElMes : derivedTotal;
  const clientesPerdidosMes = override ? override.clientesPerdidosMes : derivedLost;
  const churnRatePct =
    clientesEnElMes > 0 ? Math.round((clientesPerdidosMes / clientesEnElMes) * 1000) / 10 : 0;

  return {
    monthKey,
    clientesEnElMes,
    clientesPerdidosMes,
    churnRatePct,
    hasOverride: Boolean(override)
  };
}

/**
 * Auditorías guardadas antes de este cambio tienen el identificador viejo (sin hash). Si se
 * vuelve a guardar la MISMA auditoría (mismo chat o mismo link), se reusa ese identificador
 * para no duplicarla; si es otro chat, se usa el nuevo y ya no se pisan.
 */
export function resolveEntryIdAgainst(existing: StoredAuditSummary[], audit: ChatAudit): string {
  // Abierta desde el Ranking: se guarda sobre la misma fila.
  if (audit.storedId && existing.some((item) => item.id === audit.storedId)) return audit.storedId;
  const id = auditEntryId(audit);
  const legacy = `${audit.operadorAuditado}|${audit.fechaConversacion}|${audit.horaConversacion}|${audit.dniCliente || 'sin-dni'}`;
  if (id === legacy) return id;
  if (existing.some((item) => item.id === id)) return id;
  const old = existing.find((item) => item.id === legacy);
  if (!old) return id;
  const norm = (t?: string) => String(t || '').replace(/\s+/g, ' ').trim();
  const sameLink = Boolean(audit.linkConversacion) && norm(old.linkConversacion) === norm(audit.linkConversacion);
  const oldChat = norm(old.fullAudit?.transcribedText);
  const sameChat = oldChat !== '' && oldChat === norm(audit.transcribedText);
  // Sin chat guardado (lista recortada) y sin link: no se puede saber; se asume la misma
  // auditoría solo si fue abierta desde el Ranking (mismo auditRef).
  const sameRef = Boolean(audit.auditRef) && old.fullAudit?.auditRef === audit.auditRef;
  return sameLink || sameChat || sameRef ? legacy : id;
}

export function saveAuditToStorage(audit: ChatAudit): StoredAuditSummary[] {
  // Los datos de ejemplo no se mezclan con auditorías reales.
  const existing = loadStoredAudits().filter((item) => !String(item.id).startsWith('seed-'));
  const entryId = resolveEntryIdAgainst(existing, audit);

  const tuvoCritico = deriveTuvoCritico(audit);
  const figuraEnSistemas: YesNoStatus = audit.figuraEnSistemas === 'No' ? 'No' : 'Sí';
  const riesgoChurn: ChurnRiskLevel = audit.riesgoChurn || 'Bajo';
  const clientePerdido = Boolean(audit.clientePerdido) || riesgoChurn === 'Baja Confirmada';

  const newEntry: StoredAuditSummary = {
    id: entryId,
    updatedAt: new Date().toISOString(),
    operadorAuditado: audit.operadorAuditado || 'Bot - Sin asignar',
    fechaConversacion: audit.fechaConversacion || new Date().toISOString().split('T')[0],
    horaConversacion: audit.horaConversacion || '00:00',
    canalAuditado: audit.canalAuditado || 'WhatsApp IN',
    motivoAuditoria: audit.motivoAuditoria || 'Muestra calidad',
    empresaAuditora: audit.empresaAuditora || 'Agea',
    auditor: audit.auditor || 'Calidad Agea',
    dniCliente: audit.dniCliente || '',
    linkConversacion: audit.linkConversacion || '',
    overallScore: typeof audit.overallScore === 'number' ? audit.overallScore : 0,
    tuvoCritico,
    figuraEnSistemas,
    riesgoChurn,
    clientePerdido,
    clientesEnElMes: audit.clientesEnElMes,
    clientesPerdidosMes: audit.clientesPerdidosMes,
    churnRatePct: audit.churnRatePct,
    errorCritico: {
      resolucion: audit.errorCritico?.resolucion || { status: 'Correcto', observacion: '' },
      registroEnSistemas: audit.errorCritico?.registroEnSistemas || { status: 'Correcto', observacion: '' },
      gestionRelacionada: audit.errorCritico?.gestionRelacionada || { status: 'N/A', observacion: '' }
    },
    metricsSummary: computeMetricsSummary(audit),
    fullAudit: {
      ...audit,
      tuvoCritico,
      figuraEnSistemas,
      riesgoChurn,
      clientePerdido
    }
  };

  const idx = existing.findIndex((item) => item.id === entryId);
  const updated =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? newEntry : item))
      : [newEntry, ...existing];

  memoryAudits = updated;
  writeAuditsCache(updated);
  return updated;
}

export function replaceStoredAuditsCache(audits: StoredAuditSummary[]): StoredAuditSummary[] {
  // Lo que devuelve la base manda, aunque esté vacío (sin datos de ejemplo).
  const list = Array.isArray(audits) ? audits : [];
  memoryAudits = list;
  writeAuditsCache(list);
  return list;
}

export function resetStoredAudits(): StoredAuditSummary[] {
  memoryAudits = DEFAULT_STORED_AUDITS;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_STORED_AUDITS));
    localStorage.removeItem(CHURN_OVERRIDES_KEY);
  } catch (err) {
    console.error('Error resetting stored audits:', err);
  }
  return DEFAULT_STORED_AUDITS;
}
