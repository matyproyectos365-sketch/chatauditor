export interface IntegrationConnectorStatus {
  id: 'botmaker' | 'crm1' | 'crm2';
  name: string;
  role: string;
  configured: boolean;
  envVars: string[];
  capabilities: string[];
}

export interface ConnectorFetchReport {
  id: 'botmaker' | 'crm1' | 'crm2';
  name: string;
  status: 'connected' | 'pending_credentials' | 'skipped' | 'error';
  message: string;
}

export interface ExternalSystemsContext {
  fetchedAt?: string;
  botmaker?: {
    sessionId?: string;
    channel?: string;
    operatorName?: string;
    firstResponseSeconds?: number;
    avgResponseSeconds?: number;
    closedByInactivity?: boolean;
    tags?: string[];
    transcript?: string;
    rawPayload?: Record<string, unknown>;
  };
  crm1?: {
    systemName?: string;
    dniCliente?: string;
    accountStatus?: string;
    subscriptionPlan?: string;
    ctrNumber?: string;
    typification?: string;
    openClaims?: string[];
    lastNotes?: string;
    rawPayload?: Record<string, unknown>;
  };
  crm2?: {
    systemName?: string;
    dniCliente?: string;
    billingCycleDay?: number;
    currentMonthlyPrice?: number;
    hasRejectedDebit?: boolean;
    paymentMethod?: string;
    appliedRetentionOffer?: string;
    eligibleMaxDiscount?: string;
    rawPayload?: Record<string, unknown>;
  };
}

export function getIntegrationsStatus(): IntegrationConnectorStatus[] {
  const botmakerConfigured = Boolean(
    process.env.BOTMAKER_ACCESS_TOKEN?.trim() &&
      (process.env.BOTMAKER_API_URL?.trim() || 'https://api.botmaker.com/v2.0')
  );

  const crm1Name = process.env.CRM_PRIMARY_NAME?.trim() || 'CRM 1 — Gestión (Suscriptores)';
  const crm1Configured = Boolean(
    process.env.CRM_PRIMARY_API_URL?.trim() && process.env.CRM_PRIMARY_API_KEY?.trim()
  );

  const crm2Name = process.env.CRM_SECONDARY_NAME?.trim() || 'CRM 2 — Facturación y Retención';
  const crm2Configured = Boolean(
    process.env.CRM_SECONDARY_API_URL?.trim() && process.env.CRM_SECONDARY_API_KEY?.trim()
  );

  return [
    {
      id: 'botmaker',
      name: 'Botmaker API v2.0',
      role: 'Mensajería, marcas horarias exactas, canal y tiempos SLA',
      configured: botmakerConfigured,
      envVars: ['BOTMAKER_API_URL', 'BOTMAKER_ACCESS_TOKEN'],
      capabilities: [
        'Transcripción cronológica de conversación',
        'Tiempo exacto de primera respuesta y promedio (SLA)',
        'Detección de cierre por inactividad y etiquetas de sesión'
      ]
    },
    {
      id: 'crm1',
      name: crm1Name,
      role: 'Tipificación, tickets CTR y gestiones relacionadas',
      configured: crm1Configured,
      envVars: ['CRM_PRIMARY_API_URL', 'CRM_PRIMARY_API_KEY'],
      capabilities: [
        'Validación de registro CTR-XXXXX y tipificación real',
        'Estado de suscripción y reclamos abiertos',
        'Notas internas dejadas por el operador BO'
      ]
    },
    {
      id: 'crm2',
      name: crm2Name,
      role: 'Facturación, débitos rechazados y matriz de retención',
      configured: crm2Configured,
      envVars: ['CRM_SECONDARY_API_URL', 'CRM_SECONDARY_API_KEY'],
      capabilities: [
        'Verificación de débitos rechazados y medio de pago',
        'Elegibilidad de descuento y promoción realmente aplicada',
        'Día de cierre / vencimiento e importe vigente'
      ]
    }
  ];
}

export function normalizeCanalAuditado(rawChannel?: string): string {
  const raw = String(rawChannel || '').trim();
  if (!raw) return 'WhatsApp IN';
  const lower = raw.toLowerCase();
  if (/\b(?:mail|e-?mail|correo|gmail|outlook|imap|smtp)\b/.test(lower)) {
    return 'Mail';
  }
  if (/\bwame\b|\bwa\.me\b|\bwa[\s_-]+me\b|\bwhatsapp[\s_-]*me\b/.test(lower)) {
    return 'WhatsApp WAme';
  }
  if (/\b(?:wa[\s_-]*out|whatsapp[\s_-]*out|call[\s_-]*out|reten(?:ci[oó]n)?[\s_-]*out)\b|\bout[\s_-]*\(?\s*bot[oó]n/.test(lower)) {
    return 'WhatsApp OUT';
  }
  if (/\bwebchat\b/.test(lower)) {
    return 'Webchat';
  }
  if (/\b(?:facebook|fb|messenger)\b/.test(lower)) {
    return 'Facebook y FB Messenger';
  }
  if (/\b(?:instagram|ig)\b/.test(lower)) {
    return 'Instagram';
  }
  if (/\b(?:twitter|tweet)\b/.test(lower)) {
    return 'Twitter y Tweets';
  }
  if (/\b(?:whatsapp|wa[\s_-]*in)\b/.test(lower)) {
    return 'WhatsApp IN';
  }
  return raw;
}

export function extractSessionIdFromInput(sessionId?: string, linkConversacion?: string): string {
  if (sessionId && sessionId.trim()) return sessionId.trim();
  if (!linkConversacion) return '';
  const trimmed = linkConversacion.trim();
  const segments = trimmed.split('/').filter(Boolean);
  return segments[segments.length - 1] || trimmed;
}

async function fetchBotmakerContext(params: {
  sessionId?: string;
  linkConversacion?: string;
}): Promise<{ data?: ExternalSystemsContext['botmaker']; report: ConnectorFetchReport }> {
  const token = process.env.BOTMAKER_ACCESS_TOKEN?.trim();
  const baseUrl = (process.env.BOTMAKER_API_URL?.trim() || 'https://api.botmaker.com/v2.0').replace(/\/$/, '');

  if (!token) {
    return {
      report: {
        id: 'botmaker',
        name: 'Botmaker API v2.0',
        status: 'pending_credentials',
        message: 'Pendiente de BOTMAKER_ACCESS_TOKEN en las variables de entorno del servidor.'
      }
    };
  }

  const resolvedSessionId = extractSessionIdFromInput(params.sessionId, params.linkConversacion);
  if (!resolvedSessionId) {
    return {
      report: {
        id: 'botmaker',
        name: 'Botmaker API v2.0',
        status: 'skipped',
        message: 'Ingresa un ID o Link de conversación para consultar la sesión en Botmaker.'
      }
    };
  }

  try {
    const endpoint = `${baseUrl}/chats/${encodeURIComponent(resolvedSessionId)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'access-token': token,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText})`);
    }

    const payload: any = await res.json();
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const transcriptLines = messages
      .map((m: any) => {
        const time = m.creationTime ? new Date(m.creationTime).toTimeString().slice(0, 5) : '00:00';
        const speaker = m.from === 'user' || m.from === 'customer' ? 'Cliente' : 'Operador';
        return `[${time}] ${speaker}: ${m.text || m.message || ''}`;
      })
      .filter((line: string) => line.trim().length > 0)
      .join('\n');

    return {
      data: {
        sessionId: resolvedSessionId,
        channel: payload.channelId || payload.channel,
        operatorName: payload.agentName || payload.operatorName,
        firstResponseSeconds:
          typeof payload.firstResponseTimeSec === 'number' ? payload.firstResponseTimeSec : undefined,
        avgResponseSeconds:
          typeof payload.avgResponseTimeSec === 'number' ? payload.avgResponseTimeSec : undefined,
        closedByInactivity: Boolean(payload.closedByInactivity),
        tags: Array.isArray(payload.tags) ? payload.tags : undefined,
        transcript: transcriptLines || payload.transcript,
        rawPayload: payload
      },
      report: {
        id: 'botmaker',
        name: 'Botmaker API v2.0',
        status: 'connected',
        message: `Sesión ${resolvedSessionId} recuperada correctamente desde Botmaker.`
      }
    };
  } catch (err: any) {
    return {
      report: {
        id: 'botmaker',
        name: 'Botmaker API v2.0',
        status: 'error',
        message: `No se pudo consultar Botmaker: ${err?.message || 'Error de conexión'}`
      }
    };
  }
}

async function fetchCrmContext(
  slot: 'crm1' | 'crm2',
  params: { dniCliente?: string; sessionId?: string }
): Promise<{
  data?: ExternalSystemsContext['crm1'] | ExternalSystemsContext['crm2'];
  report: ConnectorFetchReport;
}> {
  const isPrimary = slot === 'crm1';
  const name = isPrimary
    ? process.env.CRM_PRIMARY_NAME?.trim() || 'CRM 1 — Gestión (Suscriptores)'
    : process.env.CRM_SECONDARY_NAME?.trim() || 'CRM 2 — Facturación y Retención';
  const apiUrl = isPrimary
    ? process.env.CRM_PRIMARY_API_URL?.trim()
    : process.env.CRM_SECONDARY_API_URL?.trim();
  const apiKey = isPrimary
    ? process.env.CRM_PRIMARY_API_KEY?.trim()
    : process.env.CRM_SECONDARY_API_KEY?.trim();

  if (!apiUrl || !apiKey) {
    return {
      report: {
        id: slot,
        name,
        status: 'pending_credentials',
        message: `Pendiente de ${isPrimary ? 'CRM_PRIMARY_API_URL / CRM_PRIMARY_API_KEY' : 'CRM_SECONDARY_API_URL / CRM_SECONDARY_API_KEY'} en el servidor.`
      }
    };
  }

  const dni = params.dniCliente?.replace(/\D/g, '') || '';
  if (!dni) {
    return {
      report: {
        id: slot,
        name,
        status: 'skipped',
        message: `Ingresa el DNI del cliente para consultar ${name}.`
      }
    };
  }

  try {
    const cleanBase = apiUrl.replace(/\/$/, '');
    const url = `${cleanBase}?dni=${encodeURIComponent(dni)}${
      params.sessionId ? `&sessionId=${encodeURIComponent(params.sessionId)}` : ''
    }`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText})`);
    }

    const payload: any = await res.json();

    if (isPrimary) {
      return {
        data: {
          systemName: name,
          dniCliente: dni,
          accountStatus: payload.accountStatus || payload.estadoCuenta,
          subscriptionPlan: payload.subscriptionPlan || payload.plan,
          ctrNumber: payload.ctrNumber || payload.numeroGestion || payload.ctr,
          typification: payload.typification || payload.tipificacion,
          openClaims: Array.isArray(payload.openClaims || payload.reclamosAbiertos)
            ? payload.openClaims || payload.reclamosAbiertos
            : undefined,
          lastNotes: payload.lastNotes || payload.observacionesOperador,
          rawPayload: payload
        },
        report: {
          id: slot,
          name,
          status: 'connected',
          message: `Ficha de cliente DNI ${dni} recuperada desde ${name}.`
        }
      };
    }

    return {
      data: {
        systemName: name,
        dniCliente: dni,
        billingCycleDay: payload.billingCycleDay || payload.diaCierre,
        currentMonthlyPrice: payload.currentMonthlyPrice || payload.precioVigente,
        hasRejectedDebit:
          typeof payload.hasRejectedDebit === 'boolean'
            ? payload.hasRejectedDebit
            : Boolean(payload.debitoRechazado),
        paymentMethod: payload.paymentMethod || payload.medioPago,
        appliedRetentionOffer: payload.appliedRetentionOffer || payload.promoAplicada,
        eligibleMaxDiscount: payload.eligibleMaxDiscount || payload.descuentoMaximoPermitido,
        rawPayload: payload
      },
      report: {
        id: slot,
        name,
        status: 'connected',
        message: `Datos de facturación y retención DNI ${dni} recuperados desde ${name}.`
      }
    };
  } catch (err: any) {
    return {
      report: {
        id: slot,
        name,
        status: 'error',
        message: `Error al consultar ${name}: ${err?.message || 'Error de red'}`
      }
    };
  }
}

export async function fetchAllExternalContext(params: {
  dniCliente?: string;
  linkConversacion?: string;
  sessionId?: string;
  sources?: {
    botmaker?: boolean;
    crm1?: boolean;
    crm2?: boolean;
  };
}): Promise<{
  context: ExternalSystemsContext;
  reports: ConnectorFetchReport[];
}> {
  const useBotmaker = params.sources?.botmaker ?? true;
  const useCrm1 = params.sources?.crm1 ?? true;
  const useCrm2 = params.sources?.crm2 ?? true;

  const sessionId = extractSessionIdFromInput(params.sessionId, params.linkConversacion);
  const reports: ConnectorFetchReport[] = [];
  const context: ExternalSystemsContext = {
    fetchedAt: new Date().toISOString()
  };

  const tasks: Promise<void>[] = [];

  if (useBotmaker) {
    tasks.push(
      fetchBotmakerContext({ sessionId, linkConversacion: params.linkConversacion }).then((res) => {
        if (res.data) context.botmaker = res.data;
        reports.push(res.report);
      })
    );
  }

  if (useCrm1) {
    tasks.push(
      fetchCrmContext('crm1', { dniCliente: params.dniCliente, sessionId }).then((res) => {
        if (res.data) context.crm1 = res.data as ExternalSystemsContext['crm1'];
        reports.push(res.report);
      })
    );
  }

  if (useCrm2) {
    tasks.push(
      fetchCrmContext('crm2', { dniCliente: params.dniCliente, sessionId }).then((res) => {
        if (res.data) context.crm2 = res.data as ExternalSystemsContext['crm2'];
        reports.push(res.report);
      })
    );
  }

  await Promise.all(tasks);

  return { context, reports };
}

export interface DailyCandidateSession {
  sessionId: string;
  canalAuditado: string;
  operadorAuditado: string;
  fechaConversacion: string;
  horaConversacion: string;
  linkConversacion: string;
  dniCliente: string;
  chatTranscript: string;
  externalContext?: ExternalSystemsContext;
}

export async function fetchDailyBotmakerCandidates(params: {
  targetDate?: string;
  limit?: number;
}): Promise<{
  configured: boolean;
  totalDailyVolume: number;
  candidates: DailyCandidateSession[];
  message: string;
}> {
  const token = process.env.BOTMAKER_ACCESS_TOKEN?.trim();
  const baseUrl = (process.env.BOTMAKER_API_URL?.trim() || 'https://api.botmaker.com/v2.0').replace(
    /\/$/,
    ''
  );
  const targetDate = params.targetDate || new Date().toISOString().split('T')[0];
  const limit = Math.max(1, Math.min(200, params.limit || 100));

  if (!token) {
    return {
      configured: false,
      totalDailyVolume: 0,
      candidates: [],
      message:
        'Botmaker API pendiente de BOTMAKER_ACCESS_TOKEN en el servidor. Puedes cargar un lote JSON de muestra para probar el muestreo autónomo.'
    };
  }

  try {
    const fromIso = `${targetDate}T00:00:00Z`;
    const toIso = `${targetDate}T23:59:59Z`;
    const listUrl = `${baseUrl}/chats?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(
      toIso
    )}&limit=${limit}`;

    const res = await fetch(listUrl, {
      method: 'GET',
      headers: {
        'access-token': token,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(12000)
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText})`);
    }

    const payload: any = await res.json();
    const rawItems: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.chats)
          ? payload.chats
          : [];

    const totalDailyVolume =
      typeof payload?.total === 'number'
        ? payload.total
        : typeof payload?.totalCount === 'number'
          ? payload.totalCount
          : rawItems.length;

    const candidates: DailyCandidateSession[] = [];
    for (const item of rawItems) {
      const sessionId = String(item.chatId || item.id || item.sessionId || '').trim();
      if (!sessionId) continue;

      const messages = Array.isArray(item.messages) ? item.messages : [];
      const transcriptLines = messages
        .map((m: any) => {
          const time = m.creationTime
            ? new Date(m.creationTime).toTimeString().slice(0, 5)
            : '00:00';
          const speaker = m.from === 'user' || m.from === 'customer' ? 'Cliente' : 'Operador';
          return `[${time}] ${speaker}: ${m.text || m.message || ''}`;
        })
        .filter((line: string) => line.trim().length > 0)
        .join('\n');

      const transcript = transcriptLines || String(item.transcript || '').trim();
      const operatorName = String(item.agentName || item.operatorName || '').trim();
      const dniCliente = String(item.dni || item.customerDni || item.variables?.dni || '').replace(
        /\D/g,
        ''
      );

      candidates.push({
        sessionId,
        canalAuditado: normalizeCanalAuditado(String(item.channelId || item.channel || 'WhatsApp IN')),
        operadorAuditado: operatorName || 'Bot - Sin asignar',
        fechaConversacion: item.creationTime
          ? String(item.creationTime).slice(0, 10)
          : targetDate,
        horaConversacion: item.creationTime
          ? new Date(item.creationTime).toTimeString().slice(0, 5)
          : '10:00',
        linkConversacion: String(item.link || `${baseUrl}/chats/${sessionId}`),
        dniCliente,
        chatTranscript: transcript,
        externalContext: {
          fetchedAt: new Date().toISOString(),
          botmaker: {
            sessionId,
            channel: item.channelId || item.channel,
            operatorName: operatorName || undefined,
            firstResponseSeconds:
              typeof item.firstResponseTimeSec === 'number'
                ? item.firstResponseTimeSec
                : undefined,
            avgResponseSeconds:
              typeof item.avgResponseTimeSec === 'number' ? item.avgResponseTimeSec : undefined,
            closedByInactivity: Boolean(item.closedByInactivity),
            tags: Array.isArray(item.tags) ? item.tags : undefined,
            transcript: transcript || undefined
          }
        }
      });
    }

    return {
      configured: true,
      totalDailyVolume,
      candidates,
      message: `${candidates.length} conversaciones recuperadas de Botmaker para ${targetDate} (volumen total reportado: ${totalDailyVolume}).`
    };
  } catch (err: any) {
    return {
      configured: true,
      totalDailyVolume: 0,
      candidates: [],
      message: `Error al listar conversaciones diarias en Botmaker: ${err?.message || 'Error de red'}`
    };
  }
}

