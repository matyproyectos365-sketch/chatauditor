import { randomInt } from 'node:crypto';
import type { AutonomousConfig, AutonomousSamplingMode } from '../src/types.ts';
import { getDefaultPrimaryProvider } from './llmProvider.ts';

export const DEFAULT_AUTONOMOUS_CONFIG: AutonomousConfig = {
  enabled: String(process.env.AUTONOMOUS_AUDIT_ENABLED || '').toLowerCase() === 'true',
  provider: getDefaultPrimaryProvider(),
  fallbackToGemini: true,
  samplingMode: 'PERCENTAGE',
  dailyPercentage: Math.max(
    1,
    Math.min(100, Number(process.env.AUTONOMOUS_DAILY_SAMPLE_PCT) || 10)
  ),
  fixedDailyQuota: 15,
  minDailyAudits: 3,
  maxDailyAudits: 50,
  intervalMinutes: Math.max(
    5,
    Math.min(1440, Number(process.env.AUTONOMOUS_CHECK_INTERVAL_MIN) || 60)
  ),
  estimatedDailyVolume: 120,
  stratifiedByOperator: true,
  injectLearnedBackup: true,
  maxDailyBudgetUsd: Math.max(
    0.05,
    Math.min(
      5000,
      Number((Number(process.env.AUTONOMOUS_MAX_DAILY_BUDGET_USD) || 5).toFixed(2))
    )
  )
};

export function sanitizeAutonomousConfig(
  raw?: Partial<AutonomousConfig> | null,
  current: AutonomousConfig = DEFAULT_AUTONOMOUS_CONFIG
): AutonomousConfig {
  const samplingMode: AutonomousSamplingMode =
    raw?.samplingMode === 'STATISTICAL' ||
    raw?.samplingMode === 'FIXED' ||
    raw?.samplingMode === 'PERCENTAGE'
      ? raw.samplingMode
      : current.samplingMode;

  const provider =
    raw?.provider === 'copilot' || raw?.provider === 'gemini'
      ? raw.provider
      : current.provider;

  const minDailyAudits =
    typeof raw?.minDailyAudits === 'number' && Number.isFinite(raw.minDailyAudits)
      ? Math.max(1, Math.min(200, Math.round(raw.minDailyAudits)))
      : current.minDailyAudits;

  const maxDailyAudits =
    typeof raw?.maxDailyAudits === 'number' && Number.isFinite(raw.maxDailyAudits)
      ? Math.max(minDailyAudits, Math.min(500, Math.round(raw.maxDailyAudits)))
      : Math.max(minDailyAudits, current.maxDailyAudits);

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : current.enabled,
    provider,
    fallbackToGemini:
      typeof raw?.fallbackToGemini === 'boolean'
        ? raw.fallbackToGemini
        : current.fallbackToGemini,
    samplingMode,
    dailyPercentage:
      typeof raw?.dailyPercentage === 'number' && Number.isFinite(raw.dailyPercentage)
        ? Math.max(1, Math.min(100, Math.round(raw.dailyPercentage)))
        : current.dailyPercentage,
    fixedDailyQuota:
      typeof raw?.fixedDailyQuota === 'number' && Number.isFinite(raw.fixedDailyQuota)
        ? Math.max(1, Math.min(500, Math.round(raw.fixedDailyQuota)))
        : current.fixedDailyQuota,
    minDailyAudits,
    maxDailyAudits,
    intervalMinutes:
      typeof raw?.intervalMinutes === 'number' && Number.isFinite(raw.intervalMinutes)
        ? Math.max(5, Math.min(1440, Math.round(raw.intervalMinutes)))
        : current.intervalMinutes,
    estimatedDailyVolume:
      typeof raw?.estimatedDailyVolume === 'number' &&
      Number.isFinite(raw.estimatedDailyVolume)
        ? Math.max(1, Math.min(50000, Math.round(raw.estimatedDailyVolume)))
        : current.estimatedDailyVolume,
    stratifiedByOperator:
      typeof raw?.stratifiedByOperator === 'boolean'
        ? raw.stratifiedByOperator
        : current.stratifiedByOperator,
    injectLearnedBackup:
      typeof raw?.injectLearnedBackup === 'boolean'
        ? raw.injectLearnedBackup
        : current.injectLearnedBackup,
    maxDailyBudgetUsd:
      typeof raw?.maxDailyBudgetUsd === 'number' && Number.isFinite(raw.maxDailyBudgetUsd)
        ? Math.max(0.05, Math.min(5000, Number(raw.maxDailyBudgetUsd.toFixed(2))))
        : current.maxDailyBudgetUsd
  };
}

/**
 * Calculates daily audit sample quota using:
 * - PERCENTAGE: N * (pct / 100), clamped within [minDailyAudits, maxDailyAudits]
 * - STATISTICAL: 95% confidence (Z=1.96), p=0.5, e=0.05 finite-population Cochran formula
 * - FIXED: fixedDailyQuota, clamped within [1, maxDailyAudits]
 */
export function calculateDailySampleQuota(
  totalDailyVolume: number,
  config: AutonomousConfig
): number {
  const N = Math.max(0, Math.round(totalDailyVolume));
  if (N === 0) return 0;

  let rawQuota = config.fixedDailyQuota;

  if (config.samplingMode === 'PERCENTAGE') {
    rawQuota = Math.round((N * config.dailyPercentage) / 100);
    rawQuota = Math.max(config.minDailyAudits, Math.min(config.maxDailyAudits, rawQuota));
  } else if (config.samplingMode === 'STATISTICAL') {
    const z2p1p = 1.96 * 1.96 * 0.25; // 0.9604
    const e2 = 0.05 * 0.05; // 0.0025
    const cochran = (N * z2p1p) / (e2 * Math.max(1, N - 1) + z2p1p);
    rawQuota = Math.ceil(cochran);
    rawQuota = Math.max(config.minDailyAudits, Math.min(config.maxDailyAudits, rawQuota));
  } else {
    rawQuota = Math.max(1, Math.min(config.maxDailyAudits, config.fixedDailyQuota));
  }

  return Math.max(1, Math.min(N, rawQuota));
}

function cryptoShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function selectRandomSample<T extends { operadorAuditado?: string }>(
  candidates: T[],
  count: number,
  stratifiedByOperator = true
): T[] {
  if (count <= 0 || candidates.length === 0) return [];
  if (count >= candidates.length) return cryptoShuffle(candidates);

  if (!stratifiedByOperator) {
    return cryptoShuffle(candidates).slice(0, count);
  }

  // Group by operator, shuffle within each operator & round-robin in shuffled operator order
  const buckets = new Map<string, T[]>();
  for (const item of candidates) {
    const opKey = (item.operadorAuditado || 'Sin operador').trim();
    const list = buckets.get(opKey) || [];
    list.push(item);
    buckets.set(opKey, list);
  }

  const shuffledBuckets = cryptoShuffle(
    Array.from(buckets.values()).map((group) => cryptoShuffle(group))
  );

  const selected: T[] = [];
  let round = 0;
  while (selected.length < count) {
    let addedInRound = false;
    for (const bucket of shuffledBuckets) {
      if (round < bucket.length && selected.length < count) {
        selected.push(bucket[round]);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round++;
  }

  return selected;
}
