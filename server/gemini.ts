import {
  GoogleGenAI,
  GenerateContentParameters,
  GenerateContentResponse,
  ThinkingLevel
} from "@google/genai";

let googleGenAI: GoogleGenAI | null = null;

// Separate cooldown maps:
// 1. Daily/free-tier 429 quota exhaustion (skip model for 30 min)
// 2. Transient 503 high-demand spike (short 20s soft preference to try alternate model first)
const dailyQuotaCooldownUntil = new Map<string, number>();
const transientCooldownUntil = new Map<string, number>();

export function getGemini(): GoogleGenAI {
  if (!googleGenAI) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY environment variable is required");
    }
    googleGenAI = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        timeout: 45000,
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return googleGenAI;
}

function isQuotaExhaustedError(errMessage: string, status: unknown): boolean {
  const lower = errMessage.toLowerCase();
  return (
    status === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota exceeded") ||
    lower.includes("perday") ||
    lower.includes("freetier")
  );
}

function isDailyQuotaLimit(errMessage: string): boolean {
  const lower = errMessage.toLowerCase();
  return (
    lower.includes("perday") ||
    lower.includes("per day") ||
    lower.includes("generate_content_free_tier_requests") ||
    (lower.includes("retry in") && (lower.includes("h") || lower.includes("m")))
  );
}

function isUnavailableOrDemandError(errMessage: string, status: unknown): boolean {
  const lower = errMessage.toLowerCase();
  return (
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("try again later")
  );
}

function adaptConfigForModel(
  config: GenerateContentParameters["config"],
  modelName: string,
  abortSignal: AbortSignal
): GenerateContentParameters["config"] {
  const nextConfig: Record<string, any> = {
    ...(config || {}),
    abortSignal,
  };

  if (nextConfig.thinkingConfig?.thinkingLevel) {
    const requested = nextConfig.thinkingConfig.thinkingLevel;
    // gemini-4-hydrogen supports LOW/MEDIUM/HIGH/XHIGH (MINIMAL returns 400).
    if (modelName === "gemini-4-hydrogen" && requested === ThinkingLevel.MINIMAL) {
      nextConfig.thinkingConfig = {
        ...nextConfig.thinkingConfig,
        thinkingLevel: ThinkingLevel.LOW,
      };
    }
  }

  return nextConfig;
}

/**
 * Executes a generateContent call with immediate 503/429 failover across free-tier models,
 * per-attempt abort timeouts, jittered backoff across rounds, and strict total time budget.
 */
export async function generateContentWithRetry(
  params: GenerateContentParameters,
  maxRounds = 3,
  delayMs = 2000,
  totalBudgetMs = 75000,
  onRetryStatus?: (msg: string) => void
): Promise<GenerateContentResponse> {
  const ai = getGemini();

  const preferredModel = params.model || "gemini-3.1-flash-lite";
  const alternateModel =
    preferredModel === "gemini-3.1-flash-lite"
      ? "gemini-4-hydrogen"
      : "gemini-3.1-flash-lite";

  const candidateModels = [preferredModel, alternateModel];
  const startedAt = Date.now();
  let lastError: any = null;

  for (let round = 0; round < maxRounds; round++) {
    const now = Date.now();
    if (round > 0 && now - startedAt >= totalBudgetMs && lastError) {
      break;
    }

    // Filter out models with exhausted daily quota; sort models NOT in transient 503 cooldown first
    const nonDailyExhausted = candidateModels.filter(
      (m) => (dailyQuotaCooldownUntil.get(m) || 0) <= now
    );
    const pool = nonDailyExhausted.length > 0 ? nonDailyExhausted : candidateModels;
    const orderedModels = [...pool].sort((a, b) => {
      const aHot = (transientCooldownUntil.get(a) || 0) > now ? 1 : 0;
      const bHot = (transientCooldownUntil.get(b) || 0) > now ? 1 : 0;
      return aHot - bHot;
    });

    let allFailedTransientlyThisRound = true;

    for (let mIdx = 0; mIdx < orderedModels.length; mIdx++) {
      const modelName = orderedModels[mIdx];
      const elapsed = Date.now() - startedAt;
      if (elapsed >= totalBudgetMs && lastError) {
        throw lastError;
      }

      const remainingMs = Math.max(12000, totalBudgetMs - elapsed);
      const perAttemptTimeoutMs = Math.min(42000, remainingMs);
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new Error("Gemini request timeout")),
        perAttemptTimeoutMs
      );

      try {
        console.log(
          `Calling Gemini API [Model: ${modelName}, Round: ${round + 1}/${maxRounds}]...`
        );
        const response = await ai.models.generateContent({
          ...params,
          model: modelName,
          config: adaptConfigForModel(params.config, modelName, controller.signal),
        });
        clearTimeout(timer);
        transientCooldownUntil.delete(modelName);
        return response;
      } catch (err: any) {
        clearTimeout(timer);
        lastError = err;
        const errMessage = err?.message || String(err);
        const status = err?.status || err?.code;

        const isQuota = isQuotaExhaustedError(errMessage, status);
        if (isQuota && isDailyQuotaLimit(errMessage)) {
          dailyQuotaCooldownUntil.set(modelName, Date.now() + 30 * 60 * 1000);
          console.log(`Daily quota cooldown set for ${modelName}; switching to alternate model.`);
          onRetryStatus?.("Cuota alcanzada en modelo principal, cambiando a respaldo...");
          continue;
        }

        const isTimeout =
          err?.name === "AbortError" ||
          errMessage.toLowerCase().includes("timeout") ||
          errMessage.toLowerCase().includes("abort");

        const isUnavailable = isUnavailableOrDemandError(errMessage, status);

        if (isUnavailable || isTimeout || isQuota) {
          // Immediately fail over to the next model without sleeping when a model returns 503/timeout
          transientCooldownUntil.set(modelName, Date.now() + 20 * 1000);
          console.log(
            `Failover triggered from ${modelName} (status: ${status || (isTimeout ? "TIMEOUT" : "BUSY")}) -> trying alternate model.`
          );
          onRetryStatus?.(
            `Alta demanda detectada en IA (reintento ${round + 1}/${maxRounds}), probando respaldo...`
          );
          continue;
        }

        // Non-transient error (e.g. 400 invalid schema/prompt, 403 key error) -> don't keep looping unnecessarily
        allFailedTransientlyThisRound = false;
        throw err;
      }
    }

    if (!allFailedTransientlyThisRound) {
      break;
    }

    // Backoff with jitter before the next round if there is remaining budget
    if (round < maxRounds - 1) {
      const jitter = Math.floor(Math.random() * 800);
      const waitTime = Math.min(10000, delayMs * Math.pow(1.75, round)) + jitter;
      const remainingBudget = totalBudgetMs - (Date.now() - startedAt);
      if (remainingBudget <= waitTime + 6000) {
        break;
      }
      onRetryStatus?.(
        `Modelo de IA congestionado temporalmente; reintentando (${round + 2}/${maxRounds})...`
      );
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }
  }

  throw lastError;
}
