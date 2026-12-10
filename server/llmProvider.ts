import { generateContentWithRetry } from './gemini.ts';
import type { AiUsageCostRecord, LlmProviderId, LlmProviderStatus } from '../src/types.ts';

export function estimateLlmCostUsd(
  provider: LlmProviderId,
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const cleanModel = (model || '').toLowerCase();
  let inputPer1M = 0.1;
  let outputPer1M = 0.4;

  if (provider === 'copilot') {
    if (cleanModel.includes('mini') || cleanModel.includes('3.5')) {
      inputPer1M = 0.15;
      outputPer1M = 0.6;
    } else {
      inputPer1M = 2.5;
      outputPer1M = 10.0;
    }
  } else {
    if (cleanModel.includes('pro') || cleanModel.includes('hydrogen')) {
      inputPer1M = 0.3;
      outputPer1M = 1.2;
    } else {
      inputPer1M = 0.1;
      outputPer1M = 0.4;
    }
  }

  const rawUsd = (Math.max(0, inputTokens) / 1_000_000) * inputPer1M +
    (Math.max(0, outputTokens) / 1_000_000) * outputPer1M;
  return Number(rawUsd.toFixed(6));
}

function isDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  const match172 = lower.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function validateCopilotEndpointUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('COPILOT_API_URL debe utilizar protocolo HTTPS o HTTP.');
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error('COPILOT_API_URL apunta a una dirección restringida o privada no permitida.');
  }
  return parsed;
}

export function getDefaultPrimaryProvider(): LlmProviderId {
  const envPref = String(process.env.LLM_PRIMARY_PROVIDER || '').toLowerCase().trim();
  if (
    envPref === 'copilot' &&
    process.env.COPILOT_API_URL?.trim() &&
    process.env.COPILOT_API_KEY?.trim()
  ) {
    return 'copilot';
  }
  return 'gemini';
}

export function getLlmProvidersStatus(): {
  defaultProvider: LlmProviderId;
  providers: LlmProviderStatus[];
} {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const copilotRawUrl = process.env.COPILOT_API_URL?.trim() || '';
  const copilotKey = process.env.COPILOT_API_KEY?.trim() || '';
  const copilotModel = process.env.COPILOT_MODEL?.trim() || 'gpt-4o';

  let copilotHost: string | undefined;
  let copilotUrlValid = false;
  if (copilotRawUrl) {
    try {
      const parsed = validateCopilotEndpointUrl(copilotRawUrl);
      copilotHost = parsed.host;
      copilotUrlValid = true;
    } catch {
      copilotUrlValid = false;
    }
  }

  return {
    defaultProvider: getDefaultPrimaryProvider(),
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini',
        description:
          'Motor multimodal nativo (texto, PDFs y capturas) con esquema JSON estricto.',
        configured: geminiConfigured,
        model: 'gemini-3.1-flash-lite',
        envVars: ['GEMINI_API_KEY']
      },
      {
        id: 'copilot',
        name: 'Microsoft Copilot / Azure OpenAI API',
        description:
          'Motor externo compatible con Chat Completions (Copilot Studio / Azure OpenAI / OpenAI) heredando el Backup de Conocimiento Gemini.',
        configured: Boolean(copilotUrlValid && copilotKey),
        model: copilotModel,
        envVars: ['COPILOT_API_URL', 'COPILOT_API_KEY', 'COPILOT_MODEL', 'COPILOT_API_VERSION'],
        endpointHost: copilotHost
      }
    ]
  };
}

function buildCopilotRequestTarget(parsedUrl: URL): {
  endpointUrl: string;
  isAzure: boolean;
} {
  const isAzure =
    parsedUrl.hostname.toLowerCase().includes('openai.azure.com') ||
    parsedUrl.pathname.toLowerCase().includes('/openai/deployments/');
  const apiVersion = process.env.COPILOT_API_VERSION?.trim() || '2024-10-21';

  const finalUrl = new URL(parsedUrl.toString());
  if (!isAzure && !finalUrl.pathname.toLowerCase().includes('chat/completions')) {
    finalUrl.pathname = `${finalUrl.pathname.replace(/\/$/, '')}/chat/completions`;
  }
  if (isAzure && !finalUrl.searchParams.has('api-version')) {
    finalUrl.searchParams.set('api-version', apiVersion);
  }
  return { endpointUrl: finalUrl.toString(), isAzure };
}

export async function generateAuditJsonWithCopilot(params: {
  prompt: string;
  schemaSummary: string;
  onStage?: (stage: string) => void;
  timeoutMs?: number;
}): Promise<{ rawText: string; usage: AiUsageCostRecord }> {
  const rawUrl = process.env.COPILOT_API_URL?.trim();
  const apiKey = process.env.COPILOT_API_KEY?.trim();
  const model = process.env.COPILOT_MODEL?.trim() || 'gpt-4o';

  if (!rawUrl || !apiKey) {
    const err: any = new Error(
      'Copilot API no está configurada en el servidor (faltan COPILOT_API_URL y/o COPILOT_API_KEY en Secrets/.env).'
    );
    err.status = 400;
    throw err;
  }

  const parsedUrl = validateCopilotEndpointUrl(rawUrl);
  const { endpointUrl, isAzure } = buildCopilotRequestTarget(parsedUrl);

  const systemPrompt =
    'Eres AuditIA BO Senior QA. Responde EXCLUSIVAMENTE con un objeto JSON válido (sin markdown ni texto fuera del JSON) que respete estrictamente todas las claves del esquema solicitado.\n' +
    params.schemaSummary;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  if (isAzure) {
    headers['api-key'] = apiKey;
  } else {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const buildRequestBody = (includeResponseFormat: boolean) =>
    JSON.stringify({
      ...(isAzure ? {} : { model }),
      temperature: 0.1,
      ...(includeResponseFormat ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: params.prompt }
      ]
    });

  const maxAttempts = 3;
  const timeoutMs = params.timeoutMs || 45000;
  let lastError: any = null;
  let useResponseFormat = true;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      params.onStage?.(
        attempt === 0
          ? 'Auditando conversación con API Copilot...'
          : `Reintentando conexión con API Copilot (intento ${attempt + 1}/${maxAttempts})...`
      );
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: buildRequestBody(useResponseFormat),
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (res.status === 400 && useResponseFormat) {
        const errText = await res.text().catch(() => '');
        if (/response_format|json_object/i.test(errText)) {
          useResponseFormat = false;
          attempt = Math.max(-1, attempt - 1);
          continue;
        }
        const badReqErr: any = new Error(
          `Error de formato en API Copilot (HTTP 400): ${errText.slice(0, 200)}`
        );
        badReqErr.status = 400;
        throw badReqErr;
      }

      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        const errBody = await res.text().catch(() => '');
        const retryErr: any = new Error(
          `API Copilot ocupada temporalmente (${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
        );
        retryErr.status = res.status;
        lastError = retryErr;
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 1500 * Math.pow(2, attempt)));
          continue;
        }
        throw retryErr;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        const fatalErr: any = new Error(
          `Error en API Copilot (HTTP ${res.status}): ${errText.slice(0, 200)}`
        );
        fatalErr.status = res.status === 401 || res.status === 403 ? 403 : 502;
        throw fatalErr;
      }

      const data: any = await res.json();
      const content =
        data?.choices?.[0]?.message?.content ||
        data?.output_text ||
        data?.reply ||
        data?.text ||
        '';
      if (!String(content).trim()) {
        throw new Error('La API de Copilot devolvió una respuesta vacía.');
      }
      const rawContent = String(content);
      const inputTokens =
        Number(data?.usage?.prompt_tokens) ||
        Math.ceil((systemPrompt.length + params.prompt.length) / 4);
      const outputTokens =
        Number(data?.usage?.completion_tokens) || Math.ceil(rawContent.length / 4);

      return {
        rawText: rawContent,
        usage: {
          provider: 'copilot',
          model,
          inputTokens,
          outputTokens,
          estimatedCostUsd: estimateLlmCostUsd('copilot', model, inputTokens, outputTokens)
        }
      };
    } catch (err: any) {
      lastError = err;
      const isTransient =
        err?.name === 'AbortError' ||
        err?.status === 429 ||
        err?.status === 502 ||
        err?.status === 503 ||
        err?.status === 504;
      if (!isTransient || attempt >= maxAttempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1500 * Math.pow(2, attempt)));
    }
  }

  throw lastError || new Error('No se pudo completar la auditoría con API Copilot.');
}

export async function generateAuditJsonWithProvider(params: {
  preferredProvider?: LlmProviderId;
  fallbackToGemini?: boolean;
  prompt: string;
  schemaSummary: string;
  geminiSchema: any;
  ThinkingLevelEnum: any;
  isAsyncJob: boolean;
  totalBudgetMs: number;
  onStage?: (stage: string) => void;
}): Promise<{ rawText: string; providerUsed: LlmProviderId; usage: AiUsageCostRecord }> {
  const chosen: LlmProviderId =
    params.preferredProvider === 'copilot' || params.preferredProvider === 'gemini'
      ? params.preferredProvider
      : getDefaultPrimaryProvider();

  if (chosen === 'copilot') {
    try {
      const copilotRes = await generateAuditJsonWithCopilot({
        prompt: params.prompt,
        schemaSummary: params.schemaSummary,
        onStage: params.onStage,
        timeoutMs: Math.min(60000, Math.max(25000, params.totalBudgetMs))
      });
      return {
        rawText: copilotRes.rawText,
        providerUsed: 'copilot',
        usage: copilotRes.usage
      };
    } catch (copilotErr: any) {
      if (params.fallbackToGemini && process.env.GEMINI_API_KEY?.trim()) {
        params.onStage?.('Copilot no disponible temporalmente; respaldando con Gemini...');
      } else {
        throw copilotErr;
      }
    }
  }

  const geminiModel = 'gemini-3.1-flash-lite';
  const response = await generateContentWithRetry(
    {
      model: geminiModel,
      contents: params.prompt,
      config: {
        thinkingConfig: {
          thinkingLevel: params.ThinkingLevelEnum.LOW
        },
        // Mismo chat → mismo formulario: sin esto Gemini usa su temperatura por defecto
        // (alta) y cada carga del mismo monitoreo puede dar respuestas distintas.
        ...geminiAuditSampling(),
        responseMimeType: 'application/json',
        responseSchema: params.geminiSchema
      }
    },
    params.isAsyncJob ? 5 : 2,
    params.isAsyncJob ? 2000 : 1200,
    params.totalBudgetMs,
    params.onStage
  );

  const rawText =
    response.text || response.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const usageMeta = (response as any)?.usageMetadata;
  const inputTokens =
    Number(usageMeta?.promptTokenCount) || Math.ceil(params.prompt.length / 4);
  const outputTokens =
    Number(usageMeta?.candidatesTokenCount) || Math.ceil(rawText.length / 4);

  return {
    rawText,
    providerUsed: 'gemini',
    usage: {
      provider: 'gemini',
      model: geminiModel,
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateLlmCostUsd('gemini', geminiModel, inputTokens, outputTokens)
    }
  };
}

/**
 * Parámetros de muestreo de la auditoría con Gemini. Temperatura baja y semilla fija para
 * que el mismo chat dé el mismo resultado. Se pueden cambiar sin tocar código con
 * GEMINI_AUDIT_TEMPERATURE (0 a 2) y GEMINI_AUDIT_SEED (entero; vacío = sin semilla).
 */
export function geminiAuditSampling(env: NodeJS.ProcessEnv = process.env): { temperature: number; seed?: number } {
  const t = Number(env.GEMINI_AUDIT_TEMPERATURE);
  const temperature = env.GEMINI_AUDIT_TEMPERATURE !== undefined && env.GEMINI_AUDIT_TEMPERATURE !== '' && Number.isFinite(t) && t >= 0 && t <= 2 ? t : 0.1;
  const rawSeed = env.GEMINI_AUDIT_SEED;
  if (rawSeed !== undefined && rawSeed.trim() === '') return { temperature };
  const seed = rawSeed === undefined ? 2026 : Number(rawSeed);
  return Number.isInteger(seed) ? { temperature, seed } : { temperature };
}

