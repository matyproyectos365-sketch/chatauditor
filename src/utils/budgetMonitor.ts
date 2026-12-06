import type { AiUsageCostRecord, DailyBudgetStatus } from '../types';

const MAX_DAILY_BUDGET_KEY = 'auditia_max_daily_budget_usd_v1';
const DAILY_SPEND_STORAGE_KEY = 'auditia_daily_spend_v1';

interface LocalDailySpendRecord {
  date: string;
  spentUsd: number;
  auditsCount: number;
  inputTokens: number;
  outputTokens: number;
}

function getTodayDateKey(): string {
  return new Date().toISOString().split('T')[0];
}

export function sanitizeBudgetUsd(val: unknown, fallback = 5): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(0.05, Math.min(5000, Number(num.toFixed(2))));
}

export function loadSavedMaxDailyBudgetUsd(fallback = 5): number {
  try {
    const raw = localStorage.getItem(MAX_DAILY_BUDGET_KEY);
    if (raw === null) return fallback;
    return sanitizeBudgetUsd(Number(raw), fallback);
  } catch {
    return fallback;
  }
}

export function saveMaxDailyBudgetUsd(amount: number): number {
  const safe = sanitizeBudgetUsd(amount, 5);
  try {
    localStorage.setItem(MAX_DAILY_BUDGET_KEY, String(safe));
  } catch {
    // ignore storage errors
  }
  return safe;
}

export function loadLocalDailySpend(): LocalDailySpendRecord {
  const today = getTodayDateKey();
  try {
    const raw = localStorage.getItem(DAILY_SPEND_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === today) {
        return {
          date: today,
          spentUsd: Number(parsed.spentUsd) || 0,
          auditsCount: Number(parsed.auditsCount) || 0,
          inputTokens: Number(parsed.inputTokens) || 0,
          outputTokens: Number(parsed.outputTokens) || 0
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    date: today,
    spentUsd: 0,
    auditsCount: 0,
    inputTokens: 0,
    outputTokens: 0
  };
}

export function recordLocalAiUsage(usage?: AiUsageCostRecord): LocalDailySpendRecord {
  const current = loadLocalDailySpend();
  const next: LocalDailySpendRecord = {
    date: current.date,
    spentUsd: Number((current.spentUsd + Math.max(0, usage?.estimatedCostUsd || 0)).toFixed(6)),
    auditsCount: current.auditsCount + 1,
    inputTokens: current.inputTokens + Math.max(0, usage?.inputTokens || 0),
    outputTokens: current.outputTokens + Math.max(0, usage?.outputTokens || 0)
  };
  try {
    localStorage.setItem(DAILY_SPEND_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function syncLocalDailySpendFromDb(snapshot: {
  dateKey?: string;
  spentUsd?: number;
  auditsCount?: number;
  inputTokens?: number;
  outputTokens?: number;
}): LocalDailySpendRecord {
  const today = getTodayDateKey();
  const current = loadLocalDailySpend();
  if (snapshot.dateKey && snapshot.dateKey !== today) {
    return current;
  }
  const merged: LocalDailySpendRecord = {
    date: today,
    spentUsd: Number(Math.max(current.spentUsd, Number(snapshot.spentUsd) || 0).toFixed(6)),
    auditsCount: Math.max(current.auditsCount, Number(snapshot.auditsCount) || 0),
    inputTokens: Math.max(current.inputTokens, Number(snapshot.inputTokens) || 0),
    outputTokens: Math.max(current.outputTokens, Number(snapshot.outputTokens) || 0)
  };
  try {
    localStorage.setItem(DAILY_SPEND_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
  return merged;
}

export function computeEffectiveBudgetStatus(
  maxDailyBudgetUsd: number,
  serverStatus?: DailyBudgetStatus | null
): DailyBudgetStatus {
  const today = getTodayDateKey();
  const local = loadLocalDailySpend();
  const validServer = serverStatus && serverStatus.date === today ? serverStatus : null;

  const maxBudget = sanitizeBudgetUsd(maxDailyBudgetUsd, 5);
  const spent = Number(
    Math.max(validServer?.estimatedDailySpendUsd || 0, local.spentUsd).toFixed(4)
  );
  const auditsCountToday = Math.max(
    validServer?.auditsCountToday || 0,
    local.auditsCount
  );
  const totalInputTokensToday = Math.max(
    validServer?.totalInputTokensToday || 0,
    local.inputTokens
  );
  const totalOutputTokensToday = Math.max(
    validServer?.totalOutputTokensToday || 0,
    local.outputTokens
  );

  const usagePct = Number(((spent / maxBudget) * 100).toFixed(1));
  const remainingUsd = Number(Math.max(0, maxBudget - spent).toFixed(4));

  return {
    date: today,
    maxDailyBudgetUsd: maxBudget,
    estimatedDailySpendUsd: spent,
    usagePct,
    remainingUsd,
    auditsCountToday,
    totalInputTokensToday,
    totalOutputTokensToday,
    alertThresholdPct: 80,
    isWarning80Pct: usagePct >= 80,
    isExceeded100Pct: usagePct >= 100
  };
}
