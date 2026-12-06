// ============================================================================
// Rasgos de una conversación para comparar casos de aprendizaje.
// Es un mecanismo de similitud contextual por reglas y palabras (no embeddings):
// intención del cliente, comportamiento del operador, tipo de gestión, canal y
// texto (TF-IDF). No manda nada extra a la IA.
// ============================================================================
import { tokenizeForRelevance } from '../utils/trainingExamples';
import { AUDIT_CRITERIA, normalizeStatus } from '../utils/learningFeedback';

export type OutcomeType =
  | 'correcto'
  | 'incorrecto'
  | 'no_aplica'
  | 'error_critico'
  | 'excepcion_autorizada';

export const OUTCOME_LABELS: Record<OutcomeType, string> = {
  correcto: 'Correcto',
  incorrecto: 'Incorrecto',
  no_aplica: 'No aplica',
  error_critico: 'Error crítico (PEC)',
  excepcion_autorizada: 'Excepción autorizada'
};

export const CRITICAL_CRITERIA = new Set(AUDIT_CRITERIA.filter((c) => c.critical).map((c) => c.key));
export const CRITERIA_KEYS = new Set(AUDIT_CRITERIA.map((c) => c.key));

/** Tipo de resultado de un criterio según la decisión de Calidad. */
export function deriveOutcomeType(criterio: string, status: string, excepcionAutorizada = false): OutcomeType {
  if (excepcionAutorizada) return 'excepcion_autorizada';
  const s = normalizeStatus(status);
  if (s === 'n/a' || s === 'no aplica' || s === 'na') return 'no_aplica';
  if (s === 'incorrecto' || (s !== 'correcto' && s !== '' && criterio === 'errorNoCritico.sla')) {
    return CRITICAL_CRITERIA.has(criterio) ? 'error_critico' : 'incorrecto';
  }
  return 'correcto';
}

const PATTERNS = {
  intencion: [
    { id: 'baja_por_precio', re: /(caro|aument|precio|no puedo pagar|no me alcanza|sub[ií]o|cobran mucho)/i },
    { id: 'baja_por_uso', re: /(no (lo )?uso|no leo|no tengo tiempo|no me interesa|ya no)/i },
    { id: 'baja_por_servicio', re: /(no llega|no lleg[oó]|reparto|entrega|canillita|no funciona|no puedo ingresar|error en la app)/i },
    { id: 'reclamo_cobro', re: /(me cobraron|cobro (doble|indebido)|d[eé]bito|reintegro|devoluci[oó]n|factura)/i },
    { id: 'mencion_legal', re: /(abogad|denuncia|defensa del consumidor|carta documento|legal)/i },
    { id: 'pide_baja', re: /(dar de baja|la baja|cancelar|desuscrib|anular)/i },
    { id: 'consulta', re: /(consulta|quer[ií]a saber|me podr[ií]as? (decir|informar))/i }
  ],
  comportamiento: [
    { id: 'ofrece_promo', re: /(te ofrezco|puedo ofrecerte|bonificad|descuento|\d+\s?%|precio fijo|promo)/i },
    { id: 'insiste', re: /(antes de (dar|darte)|te pido que lo pienses|no te conviene|segur[oa] que)/i },
    { id: 'da_baja', re: /(baja (realizada|procesada|confirmada|gestionada)|qued[oó] (dada de )?baja|procedo con la baja)/i },
    { id: 'registra_gestion', re: /(\bctr\b|n[uú]mero de gesti[oó]n|reclamo n|qued[oó] (cargad|registrad))/i },
    { id: 'informa_precio_lista', re: /(precio de lista|finalizad[oa] el plazo)/i },
    { id: 'deriva', re: /(te derivo|transfiero|otro sector|otra [aá]rea)/i }
  ],
  gestion: [
    { id: 'retencion', re: /(promo|descuento|bonificad|precio fijo|te ofrezco)/i },
    { id: 'baja_directa', re: /(baja (realizada|procesada|confirmada)|procedo con la baja)/i },
    { id: 'reclamo', re: /(reclamo|no llega|cobro indebido|reintegro)/i }
  ]
};

export interface ConversationFeatures {
  intenciones: string[];
  comportamiento: string[];
  tipoGestion: string;
  tokens: string[];
}

const detect = (list: { id: string; re: RegExp }[], text: string) => list.filter((p) => p.re.test(text)).map((p) => p.id);

/** Separa líneas del cliente y del operador cuando el chat viene con "Cliente:" / "Operador:". */
function splitSpeakers(text: string): { cliente: string; operador: string } {
  const cliente: string[] = [];
  const operador: string[] = [];
  for (const raw of String(text || '').split(/\n|\|/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(\[[^\]]*\]\s*)?(cliente|usuario|suscriptor)\s*:/i.test(line)) cliente.push(line);
    else operador.push(line);
  }
  return { cliente: cliente.join(' '), operador: operador.join(' ') };
}

export function extractConversationFeatures(text: string): ConversationFeatures {
  const { cliente, operador } = splitSpeakers(text);
  const clientText = cliente || text;
  const opText = operador || text;
  const gestion = detect(PATTERNS.gestion, opText);
  return {
    intenciones: detect(PATTERNS.intencion, clientText),
    comportamiento: detect(PATTERNS.comportamiento, opText),
    tipoGestion: gestion.includes('baja_directa') ? 'baja_directa' : gestion[0] || 'otra',
    tokens: tokenizeForRelevance(text)
  };
}

export const jaccard = (a: string[], b: string[]): number => {
  if (a.length === 0 && b.length === 0) return 0;
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
};

export const normalizeCanalKey = (c: string) =>
  String(c || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// ---------------------------------------------------------------------------
// Vectores TF-IDF
// ---------------------------------------------------------------------------
export type SparseVec = Map<string, number>;

export function buildIdf(docs: string[][]): Map<string, number> {
  const df = new Map<string, number>();
  for (const toks of docs) for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
  const n = Math.max(1, docs.length);
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log(1 + n / d));
  return idf;
}

export function tfidf(tokens: string[], idf: Map<string, number>): SparseVec {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
  const v: SparseVec = new Map();
  let norm = 0;
  for (const [t, n] of tf) {
    const w = (1 + Math.log(n)) * (idf.get(t) ?? Math.log(2));
    v.set(t, w);
    norm += w * w;
  }
  norm = Math.sqrt(norm) || 1;
  for (const [t, w] of v) v.set(t, w / norm);
  return v;
}

export function cosine(a: SparseVec, b: SparseVec): number {
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of s) {
    const o = l.get(t);
    if (o) dot += w * o;
  }
  return dot;
}

export interface ContextSimilarityInput {
  vec: SparseVec;
  features: ConversationFeatures;
  canal: string;
}

/** Similitud de contexto entre 0 y 1. Pesos documentados en CAMBIOS: estimados, no calibrados. */
export function contextSimilarity(a: ContextSimilarityInput, b: ContextSimilarityInput): number {
  const text = cosine(a.vec, b.vec);
  const intent = jaccard(a.features.intenciones, b.features.intenciones);
  const behaviour = jaccard(a.features.comportamiento, b.features.comportamiento);
  const canal = a.canal && normalizeCanalKey(a.canal) === normalizeCanalKey(b.canal) ? 1 : 0;
  const gestion = a.features.tipoGestion === b.features.tipoGestion ? 1 : 0;
  return 0.5 * text + 0.18 * intent + 0.17 * behaviour + 0.1 * canal + 0.05 * gestion;
}
