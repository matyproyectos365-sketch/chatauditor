import type {
  LearnedInsightEntry,
  TrainingChatExample,
  TrainingVerdict
} from '../types';
import {
  aggregateCorrectionPatterns,
  sanitizeCorrections,
  sanitizeCriteriaMap
} from './learningFeedback';

/** Tope de seguridad de casos guardados (antes 60). No se mandan todos a la IA: se eligen los más parecidos. */
export const MAX_TRAINING_EXAMPLES = 1000;

const TRAINING_EXAMPLES_STORAGE_KEY = 'auditia_training_examples_v1';

export const TRAINING_CATEGORIES = [
  'Promociones y Escalonamiento',
  'Sistemas / Clarín Digital → Clarín.com',
  'Retención / Insistencia y Legal',
  'Cláusula Precio de Lista',
  'Registro CTR y Tipificación',
  'SLA y Tiempos de Respuesta',
  'Ortografía, Saludo y Trato',
  'General'
];

export function sanitizeTrainingVerdict(raw: unknown): TrainingVerdict {
  if (raw === 'APROBADO_OK' || raw === 'CON_MEJORAS_OM' || raw === 'REPROBADO_PEC') {
    return raw;
  }
  return 'CON_MEJORAS_OM';
}

export function sanitizeTrainingExample(raw: unknown): TrainingChatExample | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const chatTranscript = typeof obj.chatTranscript === 'string' ? obj.chatTranscript.trim() : '';
  const whatIsOk = typeof obj.whatIsOk === 'string' ? obj.whatIsOk.trim() : '';
  const whatIsNotOk = typeof obj.whatIsNotOk === 'string' ? obj.whatIsNotOk.trim() : '';

  if (!chatTranscript && !whatIsOk && !whatIsNotOk) return null;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `TRN-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim()
        : new Date().toISOString(),
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 120)
        : 'Caso entrenado por auditor',
    canalAuditado:
      typeof obj.canalAuditado === 'string' && obj.canalAuditado.trim()
        ? obj.canalAuditado.trim().slice(0, 60)
        : 'WhatsApp IN',
    verdict: sanitizeTrainingVerdict(obj.verdict),
    category:
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim().slice(0, 80)
        : 'General',
    chatTranscript: chatTranscript.slice(0, 8000),
    whatIsOk: whatIsOk.slice(0, 1500),
    whatIsNotOk: whatIsNotOk.slice(0, 1500),
    active: typeof obj.active === 'boolean' ? obj.active : true,
    sourceType:
      obj.sourceType === 'PDF' ||
      obj.sourceType === 'IMAGE' ||
      obj.sourceType === 'FILE' ||
      obj.sourceType === 'TEXT'
        ? obj.sourceType
        : 'TEXT',
    aiCriteria: sanitizeCriteriaMap(obj.aiCriteria),
    humanCriteria: sanitizeCriteriaMap(obj.humanCriteria),
    corrections: sanitizeCorrections(obj.corrections)
  };
}

export function loadTrainingExamples(): TrainingChatExample[] {
  try {
    const raw = localStorage.getItem(TRAINING_EXAMPLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeTrainingExample)
      .filter((x): x is TrainingChatExample => Boolean(x));
  } catch {
    return [];
  }
}

export function saveTrainingExamples(items: TrainingChatExample[]): TrainingChatExample[] {
  const sanitized = items
    .map(sanitizeTrainingExample)
    .filter((x): x is TrainingChatExample => Boolean(x))
    .slice(0, MAX_TRAINING_EXAMPLES);
  try {
    localStorage.setItem(TRAINING_EXAMPLES_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
  return sanitized;
}

export function mergeTrainingExamples(
  existing: TrainingChatExample[],
  incoming: TrainingChatExample[]
): TrainingChatExample[] {
  const map = new Map<string, TrainingChatExample>();
  for (const item of existing) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    map.set(item.id, item);
  }
  return Array.from(map.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_TRAINING_EXAMPLES);
}

export function trainingExamplesToLearnedLessons(
  examples: TrainingChatExample[] = loadTrainingExamples()
): LearnedInsightEntry[] {
  return examples
    .filter((ex) => ex.active)
    .slice(0, 15)
    .map((ex) => {
      const category: LearnedInsightEntry['category'] =
        ex.verdict === 'REPROBADO_PEC'
          ? 'CRITICAL_PATTERN'
          : ex.verdict === 'CON_MEJORAS_OM'
            ? 'IMPROVEMENT_PATTERN'
            : 'COACHING_STRENGTH';

      const parts: string[] = [];
      if (ex.whatIsOk) parts.push(`Está OK: ${ex.whatIsOk}`);
      if (ex.whatIsNotOk) parts.push(`No está OK: ${ex.whatIsNotOk}`);

      return {
        category,
        title: `[Caso Entrenado · ${ex.category}] ${ex.title}`,
        detail: parts.join(' | ').slice(0, 280),
        frequency: 1
      };
    });
}

// ---------------------------------------------------------------------------
// Selección de los casos más relevantes para cada chat (en vez de mandar todos)
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(
  (
    'para como pero porque este esta estos estas ese esa eso esos esas aqui alli hola buenas buenos dias tardes noches ' +
    'gracias usted ustedes vos tenes tiene tienen tengo hace hacer puede puedo podes quiero queria necesito ' +
    'cliente operador operadora agente bot mensaje chat whatsapp entonces bueno listo dale okey cuando donde ' +
    'desde hasta sobre entre tambien todo toda todos todas algo nada mucho poco muy mas menos solo ahora luego ' +
    'cual quien sera seria estoy estas estamos estan fue fueron sido siendo haber hay habia otro otra mismo misma ' +
    'cuenta favor perfecto claro saludos momento aguarde aguardo espera verifico'
  ).split(/\s+/)
);

/** Pasa a minúsculas sin tildes y se queda con palabras de 4+ letras que no sean de relleno ni marcadores de PII. */
export function tokenizeForRelevance(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\[[a-z_]+_\d+\]/g, ' ') // marcadores [DNI_1], [TEL_2]...
    .replace(/\d{1,2}:\d{2}/g, ' ') // horarios
    .split(/[^a-z0-9ñ$%]+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

type SparseVec = Map<string, number>;

function termFreq(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  return tf;
}

function tfidfVector(tf: Map<string, number>, idf: Map<string, number>): SparseVec {
  const v: SparseVec = new Map();
  let norm = 0;
  for (const [t, n] of tf) {
    const w = (1 + Math.log(n)) * (idf.get(t) ?? 1);
    v.set(t, w);
    norm += w * w;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [t, w] of v) v.set(t, w / norm);
  return v;
}

function cosine(a: SparseVec, b: SparseVec): number {
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small) {
    const o = big.get(t);
    if (o) dot += w * o;
  }
  return dot;
}

/** Temas que pesan mucho en la grilla: si el chat y el caso comparten uno, suben en el ranking. */
const TOPIC_PATTERNS: { id: string; re: RegExp }[] = [
  { id: 'precio_lista', re: /precio de lista|finalizad[oa] el plazo|lista vigente/i },
  { id: 'promo', re: /promo|descuento|bonific|\d+\s?%|\$\s?\d/i },
  { id: 'legal', re: /abogad|denuncia|defensa del consumidor|legal|carta documento/i },
  { id: 'baja', re: /dar de baja|la baja|cancelar|desuscrib/i },
  { id: 'ctr', re: /\bctr\b|gesti[oó]n n|n[uú]mero de gesti|reclamo/i },
  { id: 'clarin_digital', re: /clar[ií]n digital|clarin\.com/i },
  { id: 'deuda', re: /deuda|debito rechazado|d[eé]bito|tarjeta rechazada|factura/i },
  { id: 'papel', re: /papel|diario impreso|delivery|reparto|canillita/i }
];

function detectTopics(text: string): Set<string> {
  const out = new Set<string>();
  for (const p of TOPIC_PATTERNS) if (p.re.test(text)) out.add(p.id);
  return out;
}

const normalizeCanal = (c: string) =>
  String(c || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export interface TrainingSelectionOptions {
  transcript: string;
  canal?: string;
  /** Máximo de casos a inyectar (por defecto 6). */
  maxExamples?: number;
  /** Tope aproximado de caracteres del bloque de casos (por defecto 7000). */
  charBudget?: number;
  /** Ids a excluir (p. ej. el propio caso en una prueba de precisión). */
  excludeIds?: string[];
}

export interface SelectedTrainingExample {
  example: TrainingChatExample;
  relevance: number;
  /** Tramo del chat del caso más parecido al chat auditado. */
  excerpt: string;
}

/** Elige el tramo de ~maxLen caracteres del chat del caso que más palabras comparte con el chat auditado. */
function bestExcerpt(transcript: string, queryTerms: Set<string>, maxLen: number): string {
  const flat = String(transcript || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  const step = Math.max(80, Math.floor(maxLen / 3));
  let bestStart = 0;
  let bestScore = -1;
  for (let start = 0; start < flat.length; start += step) {
    const windowText = flat.slice(start, start + maxLen);
    const score = tokenizeForRelevance(windowText).reduce((acc, t) => acc + (queryTerms.has(t) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
    if (start + maxLen >= flat.length) break;
  }
  const excerpt = flat.slice(bestStart, bestStart + maxLen);
  return `${bestStart > 0 ? '… ' : ''}${excerpt}${bestStart + maxLen < flat.length ? ' …' : ''}`;
}

/**
 * Elige los casos de autoalimentación más útiles para auditar este chat:
 * 1) parecido de texto (TF-IDF + coseno) entre el chat y el caso (chat + qué está OK / no OK + correcciones),
 * 2) bonus por mismo canal, temas en común y por tener correcciones reales del auditor,
 * 3) diversidad (MMR) para no repetir cinco casos casi iguales,
 * 4) tope de caracteres para no inflar el prompt.
 */
export function selectRelevantTrainingExamples(
  examples: TrainingChatExample[],
  opts: TrainingSelectionOptions
): SelectedTrainingExample[] {
  const maxExamples = Math.max(0, Math.min(12, opts.maxExamples ?? 6));
  const charBudget = Math.max(1000, opts.charBudget ?? 7000);
  const excluded = new Set(opts.excludeIds || []);
  const pool = examples.filter((ex) => ex.active && !excluded.has(ex.id));
  if (pool.length === 0 || maxExamples === 0) return [];

  const docText = (ex: TrainingChatExample) =>
    [
      ex.chatTranscript,
      ex.whatIsOk,
      ex.whatIsNotOk,
      ex.category,
      ...(ex.corrections || []).map((c) => `${c.label} ${c.humanNote || ''}`)
    ].join(' ');

  const docTokens = pool.map((ex) => tokenizeForRelevance(docText(ex)));
  const queryTokens = tokenizeForRelevance(opts.transcript);
  const df = new Map<string, number>();
  for (const toks of docTokens) for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
  const n = pool.length;
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log(1 + n / d));
  const docVecs = docTokens.map((toks) => tfidfVector(termFreq(toks), idf));
  const queryVec = tfidfVector(termFreq(queryTokens), idf);
  const queryTopics = detectTopics(opts.transcript);
  const canal = normalizeCanal(opts.canal || '');
  const now = Date.now();

  const scored = pool.map((ex, i) => {
    let score = cosine(queryVec, docVecs[i]);
    if (canal && normalizeCanal(ex.canalAuditado) === canal) score += 0.08;
    const exTopics = detectTopics(docText(ex));
    let shared = 0;
    for (const t of queryTopics) if (exTopics.has(t)) shared++;
    score += Math.min(3, shared) * 0.05;
    if (ex.corrections && ex.corrections.length > 0) score += 0.06;
    // Leve preferencia por lo reciente (criterios de calidad cambian con el tiempo).
    const ageDays = Math.max(0, (now - new Date(ex.createdAt).getTime()) / 86400000) || 0;
    score += 0.04 * Math.exp(-ageDays / 120);
    return { ex, i, score };
  });

  const MIN_RELEVANCE = 0.06;
  // MMR: relevancia menos parecido a lo ya elegido.
  const LAMBDA = 0.75;
  const remaining = [...scored].sort((a, b) => b.score - a.score);
  const chosen: typeof scored = [];
  const queryTerms = new Set(queryTokens);
  let usedChars = 0;
  const out: SelectedTrainingExample[] = [];

  while (remaining.length > 0 && out.length < maxExamples) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let k = 0; k < remaining.length; k++) {
      const cand = remaining[k];
      const redundancy = chosen.reduce((m, c) => Math.max(m, cosine(docVecs[cand.i], docVecs[c.i])), 0);
      const val = LAMBDA * cand.score - (1 - LAMBDA) * redundancy;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = k;
      }
    }
    const pick = remaining.splice(bestIdx, 1)[0];
    // Casos sin parecido real agregan ruido: se descartan (salvo el mejor, para no quedar sin referencia).
    if (out.length > 0 && pick.score < MIN_RELEVANCE) continue;
    const excerptLen = out.length < 2 ? 900 : 500;
    const excerpt = bestExcerpt(pick.ex.chatTranscript, queryTerms, excerptLen);
    const cost =
      excerpt.length +
      pick.ex.whatIsOk.length +
      pick.ex.whatIsNotOk.length +
      (pick.ex.corrections || []).reduce((a, c) => a + 60 + (c.humanNote?.length || 0), 0) +
      120;
    if (usedChars + cost > charBudget && out.length > 0) continue;
    usedChars += cost;
    chosen.push(pick);
    out.push({ example: pick.ex, relevance: Math.round(pick.score * 1000) / 1000, excerpt });
  }
  return out;
}

/** Arma el bloque de "casos del auditor" para el prompt. maskFn enmascara PII antes de mandarlo a la IA. */
export function renderTrainingExamplesForPrompt(
  selected: SelectedTrainingExample[],
  allExamples: TrainingChatExample[],
  maskFn: (text: string) => string
): string {
  const patterns = aggregateCorrectionPatterns(allExamples);
  if (selected.length === 0 && patterns.length === 0) return '';

  const parts: string[] = [];
  parts.push(
    '====================================================',
    'APRENDIZAJE SUPERVISADO: CORRECCIONES DEL AUDITOR HUMANO',
    '===================================================='
  );

  if (patterns.length > 0) {
    parts.push(
      'Errores frecuentes que la IA cometió en auditorías anteriores y el auditor humano corrigió. Revisá estos criterios con especial cuidado:'
    );
    patterns.forEach((p, idx) => {
      parts.push(
        `${idx + 1}. ${p.label}: la IA marcó "${p.aiStatus}" y el auditor lo corrigió a "${p.humanStatus}" (${p.count} veces).` +
          (p.sampleNote ? ` Motivo del auditor: ${maskFn(p.sampleNote).slice(0, 220)}` : '')
      );
    });
    parts.push('');
  }

  if (selected.length > 0) {
    parts.push(
      `Casos reales cargados por el auditor, elegidos por ser los más parecidos a este chat (${selected.length} de ${allExamples.filter((e) => e.active).length}). Si el chat a auditar es equivalente, aplicá el mismo criterio; si no lo es, no lo fuerces:`
    );
    selected.forEach(({ example: ex, excerpt }, idx) => {
      const lines = [`${idx + 1}. [${ex.verdict} | ${ex.canalAuditado} | ${ex.category}] "${ex.title}"`];
      const masked = maskFn(excerpt);
      if (masked) lines.push(`   - Extracto del chat: ${masked}`);
      if (ex.corrections && ex.corrections.length > 0) {
        lines.push('   - CORRECCIONES DEL AUDITOR A LA IA (criterio prioritario):');
        for (const c of ex.corrections) {
          lines.push(
            `     · ${c.label}: IA dijo "${c.aiStatus}" → correcto es "${c.humanStatus}"` +
              (c.humanNote ? `. Motivo: ${maskFn(c.humanNote).slice(0, 260)}` : '')
          );
        }
      }
      if (ex.whatIsOk) lines.push(`   - QUÉ ESTÁ OK (Validar como Correcto): ${maskFn(ex.whatIsOk)}`);
      if (ex.whatIsNotOk) lines.push(`   - QUÉ NO ESTÁ OK (Penalizar / Corregir): ${maskFn(ex.whatIsNotOk)}`);
      parts.push(lines.join('\n'));
    });
  }
  return parts.join('\n');
}
