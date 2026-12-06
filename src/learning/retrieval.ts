// ============================================================================
// Recuperación por criterio: para cada criterio de la grilla se buscan los
// aprendizajes APROBADOS más parecidos al chat que se audita. Si ninguno es
// suficientemente parecido, no se manda nada para ese criterio (la IA evalúa con
// las reglas oficiales, sin antecedentes inventados).
// ============================================================================
import { criterionLabel } from '../utils/learningFeedback';
import {
  buildIdf,
  contextSimilarity,
  extractConversationFeatures,
  OUTCOME_LABELS,
  tfidf,
  type ConversationFeatures,
  type SparseVec
} from './features';
import type { LearningEntry } from './types';

export interface RetrievalOptions {
  transcript: string;
  canal: string;
  /** Similitud mínima (0-1) para considerar un antecedente parecido. */
  minSimilarity?: number;
  perCriterion?: number;
  maxTotal?: number;
  charBudget?: number;
}

export interface RetrievedLearning {
  entry: LearningEntry;
  similarity: number;
}

export interface RetrievalResult {
  selected: RetrievedLearning[];
  patterns: LearningEntry[];
  criteriaWithoutPrecedent: number;
}

export const DEFAULT_MIN_SIMILARITY = 0.22;

const entryText = (e: LearningEntry) => `${e.chatExcerpt} ${e.evidencia} ${e.justificacion}`;

export function selectLearningsForAudit(
  approvedEntries: LearningEntry[],
  opts: RetrievalOptions
): RetrievalResult {
  const minSim = opts.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
  const perCriterion = opts.perCriterion ?? 2;
  const maxTotal = opts.maxTotal ?? 12;
  const charBudget = opts.charBudget ?? 8000;

  // Solo conocimiento validado por humanos.
  const usable = approvedEntries.filter((e) => e.estado === 'aprobado');
  const patterns = usable.filter((e) => e.origen === 'sugerencia_sistema').slice(0, 8);
  const cases = usable.filter((e) => e.origen === 'auditor');

  const queryFeatures = extractConversationFeatures(opts.transcript);
  const docs = cases.map((e) => extractConversationFeatures(entryText(e)));
  const idf = buildIdf([queryFeatures.tokens, ...docs.map((d) => d.tokens)]);
  const query = { vec: tfidf(queryFeatures.tokens, idf), features: queryFeatures, canal: opts.canal };

  const scored: RetrievedLearning[] = cases.map((entry, i) => ({
    entry,
    similarity: Math.round(
      contextSimilarity(query, { vec: tfidf(docs[i].tokens, idf), features: docs[i], canal: entry.canal }) * 1000
    ) / 1000
  }));

  const byCriterion = new Map<string, RetrievedLearning[]>();
  for (const s of scored) {
    if (s.similarity < minSim) continue;
    const list = byCriterion.get(s.entry.criterio) || [];
    list.push(s);
    byCriterion.set(s.entry.criterio, list);
  }

  const candidates: RetrievedLearning[] = [];
  for (const list of byCriterion.values()) {
    list.sort((a, b) => b.similarity - a.similarity || b.entry.updatedAt.localeCompare(a.entry.updatedAt));
    candidates.push(...list.slice(0, perCriterion));
  }
  candidates.sort((a, b) => b.similarity - a.similarity);

  const selected: RetrievedLearning[] = [];
  let used = 0;
  for (const c of candidates) {
    if (selected.length >= maxTotal) break;
    const cost = 200 + c.entry.chatExcerpt.slice(0, 500).length + c.entry.justificacion.length + c.entry.evidencia.length;
    if (used + cost > charBudget && selected.length > 0) continue;
    used += cost;
    selected.push(c);
  }

  const criteriaCovered = new Set(selected.map((s) => s.entry.criterio));
  return { selected, patterns, criteriaWithoutPrecedent: 22 - criteriaCovered.size };
}

/** Bloque del prompt. Las reglas oficiales siempre se declaran por encima de los antecedentes. */
export function renderLearningBlock(result: RetrievalResult, maskFn: (t: string) => string): string {
  const lines: string[] = [
    '====================================================',
    'ANTECEDENTES VALIDADOS POR CALIDAD (APRENDIZAJE SUPERVISADO)',
    '====================================================',
    'PRIORIDAD: el Glosario Calidad BOT, los Errores Críticos (PEC), la anulación del puntaje por PEC, los criterios obligatorios y la Base de Promociones vigente PREVALECEN sobre cualquier antecedente. Un antecedente NO es una excepción a una regla oficial: úsalo solo para interpretar casos equivalentes. Si un antecedente contradice una regla oficial, aplica la regla oficial.'
  ];

  if (result.patterns.length > 0) {
    lines.push('', 'Errores recurrentes de la IA confirmados por Calidad (revisá estos criterios con cuidado):');
    result.patterns.forEach((p, i) => {
      lines.push(`${i + 1}. ${criterionLabel(p.criterio)}: ${maskFn(p.justificacion).slice(0, 300)}`);
    });
  }

  if (result.selected.length === 0) {
    lines.push(
      '',
      'No hay antecedentes validados suficientemente parecidos a este chat. Evaluá cada criterio exclusivamente con las reglas oficiales y el glosario. No menciones ni inventes antecedentes.'
    );
    return lines.join('\n');
  }

  lines.push(
    '',
    'Antecedentes por criterio (solo de casos parecidos). Para los criterios que no figuran acá no hay antecedentes: evaluá con las reglas oficiales sin inventar antecedentes.'
  );
  const grouped = new Map<string, typeof result.selected>();
  for (const s of result.selected) {
    const list = grouped.get(s.entry.criterio) || [];
    list.push(s);
    grouped.set(s.entry.criterio, list);
  }
  for (const [criterio, list] of grouped) {
    lines.push(`- Criterio "${criterionLabel(criterio)}":`);
    for (const { entry: e, similarity } of list) {
      lines.push(
        `  · [${e.canal} · parecido ${(similarity * 100).toFixed(0)}%] La IA marcó "${e.geminiStatus || '—'}"; Calidad validó "${e.auditorStatus}" (${OUTCOME_LABELS[e.tipoResultado]}).` +
          (e.justificacion ? ` Justificación: ${maskFn(e.justificacion).slice(0, 300)}.` : '') +
          (e.evidencia ? ` Evidencia: "${maskFn(e.evidencia).slice(0, 220)}".` : '') +
          (e.reglaGlosario ? ` Regla del glosario: ${maskFn(e.reglaGlosario).slice(0, 160)}.` : '')
      );
    }
  }
  return lines.join('\n');
}

export type { ConversationFeatures, SparseVec };
