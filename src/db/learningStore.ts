// ============================================================================
// Base de aprendizajes en PostgreSQL (sobrevive reinicios y despliegues).
// Las tablas se crean solas al primer uso (CREATE TABLE IF NOT EXISTS).
// ============================================================================
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { createPool } from './index.ts';
import { maskPII } from '../utils/piiMask.ts';
import { AUDIT_CRITERIA, normalizeStatus } from '../utils/learningFeedback.ts';
import {
  buildIdf,
  contextSimilarity,
  CRITERIA_KEYS,
  CRITICAL_CRITERIA,
  deriveOutcomeType,
  extractConversationFeatures,
  tfidf
} from '../learning/features.ts';
import {
  DEFAULT_FORMULARIO,
  type CaseSplit,
  type CriterionReview,
  type LearningCase,
  type LearningEntry,
  type LearningStatus,
  type LearningVersion
} from '../learning/types.ts';
import type { RecurringPattern } from '../learning/stats.ts';
import { suggestionText } from '../learning/stats.ts';

export class LearningError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

let poolOverride: Pool | null = null;
/** Solo para pruebas: usar otro pool. */
export const setLearningPool = (p: Pool | null) => {
  poolOverride = p;
  ready = null;
};
const pool = (): Pool => poolOverride || createPool();

let ready: Promise<void> | null = null;

export function ensureLearningTables(): Promise<void> {
  if (!ready) {
    ready = pool()
      .query(
        `CREATE TABLE IF NOT EXISTS ai_audit_outputs (
           audit_ref text PRIMARY KEY,
           chat_transcript text NOT NULL DEFAULT '',
           canal text NOT NULL DEFAULT '',
           formulario text NOT NULL DEFAULT '${DEFAULT_FORMULARIO}',
           criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
           raw_criteria jsonb,
           observaciones jsonb NOT NULL DEFAULT '{}'::jsonb,
           score double precision,
           pec boolean,
           dictamen text,
           learning_used jsonb NOT NULL DEFAULT '[]'::jsonb,
           created_by text NOT NULL DEFAULT '',
           created_at timestamptz NOT NULL DEFAULT now()
         );
         CREATE TABLE IF NOT EXISTS learning_cases (
           id text PRIMARY KEY,
           audit_ref text UNIQUE,
           chat_transcript text NOT NULL,
           canal text NOT NULL,
           formulario text NOT NULL,
           tipo_gestion text NOT NULL DEFAULT 'otra',
           gemini_criteria jsonb NOT NULL,
           reference_criteria jsonb NOT NULL,
           gemini_score double precision,
           reference_score double precision,
           gemini_pec boolean,
           reference_pec boolean,
           gemini_dictamen text,
           reference_dictamen text,
           split text NOT NULL DEFAULT 'entrenamiento',
           created_by text NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now()
         );
         CREATE TABLE IF NOT EXISTS learning_entries (
           id text PRIMARY KEY,
           case_id text REFERENCES learning_cases(id) ON DELETE SET NULL,
           criterio text NOT NULL,
           tipo_resultado text NOT NULL,
           gemini_status text NOT NULL DEFAULT '',
           gemini_observacion text NOT NULL DEFAULT '',
           auditor_status text NOT NULL,
           justificacion text NOT NULL DEFAULT '',
           evidencia text NOT NULL DEFAULT '',
           regla_glosario text NOT NULL DEFAULT '',
           canal text NOT NULL DEFAULT '',
           formulario text NOT NULL DEFAULT '${DEFAULT_FORMULARIO}',
           tipo_gestion text NOT NULL DEFAULT 'otra',
           chat_excerpt text NOT NULL DEFAULT '',
           origen text NOT NULL DEFAULT 'auditor',
           estado text NOT NULL DEFAULT 'pendiente',
           version integer NOT NULL DEFAULT 1,
           conflicto_con jsonb NOT NULL DEFAULT '[]'::jsonb,
           pattern_key text,
           created_by text NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now(),
           updated_by text NOT NULL,
           updated_at timestamptz NOT NULL DEFAULT now(),
           decided_by text,
           decided_at timestamptz,
           decision_note text
         );
         CREATE INDEX IF NOT EXISTS learning_entries_criterio_estado_idx ON learning_entries (criterio, estado);
         CREATE INDEX IF NOT EXISTS learning_entries_case_idx ON learning_entries (case_id);
         CREATE TABLE IF NOT EXISTS learning_entry_versions (
           id serial PRIMARY KEY,
           entry_id text NOT NULL REFERENCES learning_entries(id) ON DELETE CASCADE,
           version integer NOT NULL,
           action text NOT NULL,
           actor text NOT NULL,
           note text,
           snapshot jsonb NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now()
         );
         CREATE INDEX IF NOT EXISTS learning_entry_versions_entry_idx ON learning_entry_versions (entry_id, version);
         CREATE TABLE IF NOT EXISTS learning_eval_runs (
           id text PRIMARY KEY,
           status text NOT NULL,
           created_by text NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now(),
           finished_at timestamptz,
           config jsonb NOT NULL DEFAULT '{}'::jsonb,
           metrics jsonb,
           per_case jsonb,
           error text
         );
         CREATE TABLE IF NOT EXISTS learning_imports (
           id text PRIMARY KEY,
           batch_id text NOT NULL,
           file_name text NOT NULL DEFAULT '',
           row_number integer NOT NULL,
           link text,
           transcript text,
           meta jsonb NOT NULL DEFAULT '{}'::jsonb,
           reference_criteria jsonb NOT NULL,
           reference_observaciones jsonb NOT NULL DEFAULT '{}'::jsonb,
           reference_pec boolean,
           warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
           estado text NOT NULL DEFAULT 'pendiente',
           error text,
           attempts integer NOT NULL DEFAULT 0,
           audit_ref text,
           case_id text,
           created_by text NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now(),
           processed_at timestamptz
         );
         CREATE UNIQUE INDEX IF NOT EXISTS learning_imports_link_idx ON learning_imports (link) WHERE link IS NOT NULL;
         CREATE INDEX IF NOT EXISTS learning_imports_estado_idx ON learning_imports (estado, created_at);`
      )
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

// ---------------------------------------------------------------------------
// Mapeo de filas
// ---------------------------------------------------------------------------
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

function rowToEntry(r: any): LearningEntry {
  return {
    id: r.id,
    caseId: r.case_id,
    criterio: r.criterio,
    tipoResultado: r.tipo_resultado,
    geminiStatus: r.gemini_status,
    geminiObservacion: r.gemini_observacion,
    auditorStatus: r.auditor_status,
    justificacion: r.justificacion,
    evidencia: r.evidencia,
    reglaGlosario: r.regla_glosario,
    canal: r.canal,
    formulario: r.formulario,
    tipoGestion: r.tipo_gestion,
    chatExcerpt: r.chat_excerpt,
    origen: r.origen,
    estado: r.estado,
    version: r.version,
    conflictoCon: Array.isArray(r.conflicto_con) ? r.conflicto_con : [],
    patternKey: r.pattern_key,
    createdBy: r.created_by,
    createdAt: iso(r.created_at)!,
    updatedBy: r.updated_by,
    updatedAt: iso(r.updated_at)!,
    decidedBy: r.decided_by,
    decidedAt: iso(r.decided_at),
    decisionNote: r.decision_note
  };
}

function rowToCase(r: any): LearningCase {
  return {
    id: r.id,
    auditRef: r.audit_ref,
    chatTranscript: r.chat_transcript,
    canal: r.canal,
    formulario: r.formulario,
    tipoGestion: r.tipo_gestion,
    geminiCriteria: r.gemini_criteria || {},
    referenceCriteria: r.reference_criteria || {},
    geminiScore: r.gemini_score,
    referenceScore: r.reference_score,
    geminiPec: r.gemini_pec,
    referencePec: r.reference_pec,
    geminiDictamen: r.gemini_dictamen,
    referenceDictamen: r.reference_dictamen,
    split: r.split,
    createdBy: r.created_by,
    createdAt: iso(r.created_at)!
  };
}

const clip = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

// ---------------------------------------------------------------------------
// Salida original de la IA (para no confiar en lo que mande el navegador)
// ---------------------------------------------------------------------------
export interface AiAuditOutput {
  auditRef: string;
  chatTranscript: string;
  canal: string;
  formulario: string;
  criteria: Record<string, string>;
  rawCriteria: Record<string, string> | null;
  observaciones: Record<string, string>;
  score: number | null;
  pec: boolean | null;
  dictamen: string | null;
  learningUsed: string[];
  createdBy: string;
  createdAt: string;
}

export async function saveAiAuditOutput(o: Omit<AiAuditOutput, 'createdAt'>): Promise<void> {
  await ensureLearningTables();
  await pool().query(
    `INSERT INTO ai_audit_outputs (audit_ref, chat_transcript, canal, formulario, criteria, raw_criteria, observaciones, score, pec, dictamen, learning_used, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (audit_ref) DO NOTHING`,
    [
      o.auditRef,
      maskPII(o.chatTranscript).slice(0, 20000),
      clip(o.canal, 60),
      clip(o.formulario || DEFAULT_FORMULARIO, 120),
      JSON.stringify(o.criteria),
      o.rawCriteria ? JSON.stringify(o.rawCriteria) : null,
      JSON.stringify(o.observaciones),
      o.score,
      o.pec,
      o.dictamen,
      JSON.stringify(o.learningUsed),
      o.createdBy
    ]
  );
}

export async function getAiAuditOutput(auditRef: string): Promise<AiAuditOutput | null> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM ai_audit_outputs WHERE audit_ref = $1', [auditRef]);
  const r = rows[0];
  if (!r) return null;
  return {
    auditRef: r.audit_ref,
    chatTranscript: r.chat_transcript,
    canal: r.canal,
    formulario: r.formulario,
    criteria: r.criteria || {},
    rawCriteria: r.raw_criteria,
    observaciones: r.observaciones || {},
    score: r.score,
    pec: r.pec,
    dictamen: r.dictamen,
    learningUsed: Array.isArray(r.learning_used) ? r.learning_used : [],
    createdBy: r.created_by,
    createdAt: iso(r.created_at)!
  };
}

// ---------------------------------------------------------------------------
// Casos y aprendizajes
// ---------------------------------------------------------------------------
const VALID_STATUSES: Record<string, string[]> = {
  'errorCritico.gestionRelacionada': ['Correcto', 'Incorrecto', 'N/A'],
  'conocimientoSistemas.whatsapp': ['Correcto', 'Incorrecto', 'N/A']
};

/** Valida el estado según el criterio. Devuelve el estado normalizado. */
export function validateCriterionStatus(criterio: string, status: unknown): string {
  const s = clip(status, 60);
  if (!s) throw new LearningError(`Falta el estado del criterio ${criterio}.`);
  if (criterio === 'errorNoCritico.sla') return s; // SLA tiene estados propios
  const allowed = VALID_STATUSES[criterio] || ['Correcto', 'Incorrecto', 'N/A'];
  const match = allowed.find((a) => normalizeStatus(a) === normalizeStatus(s));
  if (!match) throw new LearningError(`Estado "${s}" no válido para ${criterio}.`);
  return match;
}

export const testSplitPct = () => {
  const n = Number(process.env.LEARNING_TEST_SPLIT_PCT);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : 20;
};

/** Reparto estable entrenamiento / prueba (el mismo caso cae siempre en el mismo grupo). */
export function assignSplit(caseId: string, pct = testSplitPct()): CaseSplit {
  const h = parseInt(createHash('sha256').update(caseId).digest('hex').slice(0, 8), 16) % 100;
  return h < pct ? 'prueba' : 'entrenamiento';
}

function excerptAround(transcript: string, evidencia: string, max = 1500): string {
  const flat = transcript.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const ev = evidencia.replace(/\s+/g, ' ').trim().slice(0, 60).toLowerCase();
  const idx = ev ? flat.toLowerCase().indexOf(ev) : -1;
  const start = idx > 0 ? Math.max(0, idx - Math.floor(max / 2)) : 0;
  return flat.slice(start, start + max);
}

async function insertVersion(
  c: Pool | PoolClient,
  entry: LearningEntry,
  action: string,
  actor: string,
  note: string | null
) {
  await c.query(
    `INSERT INTO learning_entry_versions (entry_id, version, action, actor, note, snapshot) VALUES ($1,$2,$3,$4,$5,$6)`,
    [entry.id, entry.version, action, actor, note, JSON.stringify(entry)]
  );
}

export const CONFLICT_SIMILARITY = 0.45;

/** Aprendizajes aprobados del mismo criterio, en contexto parecido, con la decisión contraria. */
export function findConflicts(candidate: LearningEntry, approved: LearningEntry[]): string[] {
  const same = approved.filter(
    (e) =>
      e.id !== candidate.id &&
      e.estado === 'aprobado' &&
      e.origen === 'auditor' &&
      e.criterio === candidate.criterio &&
      normalizeStatus(e.auditorStatus) !== normalizeStatus(candidate.auditorStatus)
  );
  if (same.length === 0) return [];
  const textOf = (e: LearningEntry) => `${e.chatExcerpt} ${e.evidencia} ${e.justificacion}`;
  const fc = extractConversationFeatures(textOf(candidate));
  const fs = same.map((e) => extractConversationFeatures(textOf(e)));
  const idf = buildIdf([fc.tokens, ...fs.map((f) => f.tokens)]);
  const a = { vec: tfidf(fc.tokens, idf), features: fc, canal: candidate.canal };
  return same
    .filter((e, i) => contextSimilarity(a, { vec: tfidf(fs[i].tokens, idf), features: fs[i], canal: e.canal }) >= CONFLICT_SIMILARITY)
    .map((e) => e.id);
}

export interface CreateCaseInput {
  auditRef: string;
  reviews: Record<string, CriterionReview>;
  referenceScore?: number | null;
  referencePec?: boolean | null;
  referenceDictamen?: string | null;
  formulario?: string;
  actor: string;
}

/**
 * Guarda una auditoría revisada por Calidad: el caso completo (para medir) y un
 * aprendizaje independiente por cada criterio que el auditor corrigió.
 * La respuesta "original de Gemini" se toma del servidor, no del navegador.
 */
export async function createCaseFromReview(input: CreateCaseInput): Promise<{ case: LearningCase; entries: LearningEntry[] }> {
  await ensureLearningTables();
  const ai = await getAiAuditOutput(input.auditRef);
  if (!ai) {
    throw new LearningError(
      'No se encontró la respuesta original de la IA para esta auditoría. Solo se pueden enviar a aprendizaje auditorías hechas con IA en esta versión.',
      404
    );
  }
  if (!input.reviews || typeof input.reviews !== 'object') throw new LearningError('Faltan los criterios revisados.');

  const reference: Record<string, string> = {};
  const changes: { key: string; review: CriterionReview; status: string }[] = [];
  for (const def of AUDIT_CRITERIA) {
    const review = (input.reviews as Record<string, CriterionReview>)[def.key];
    if (!review) continue;
    const status = validateCriterionStatus(def.key, review.status);
    reference[def.key] = status;
    if (review.excepcionAutorizada && CRITICAL_CRITERIA.has(def.key)) {
      throw new LearningError(
        `No se puede registrar una excepción autorizada sobre un criterio PEC (${def.label}). Las excepciones a errores críticos solo se definen en el Glosario oficial.`
      );
    }
    const geminiStatus = ai.criteria[def.key] || '';
    const changed = normalizeStatus(geminiStatus) !== normalizeStatus(status) || Boolean(review.excepcionAutorizada);
    if (changed) {
      if (!clip(review.justificacion, 2000)) {
        throw new LearningError(`Falta la justificación de la corrección en "${def.label}".`);
      }
      changes.push({ key: def.key, review, status });
    }
  }
  for (const key of Object.keys(input.reviews)) {
    if (!CRITERIA_KEYS.has(key)) throw new LearningError(`Criterio desconocido: ${key}.`);
  }
  if (Object.keys(reference).length === 0) throw new LearningError('No llegó ningún criterio revisado.');

  // Los criterios no enviados quedan como los dejó la IA (el auditor no los tocó).
  for (const [k, v] of Object.entries(ai.criteria)) if (!(k in reference)) reference[k] = v;

  const caseId = randomUUID();
  const features = extractConversationFeatures(ai.chatTranscript);
  const referencePec =
    typeof input.referencePec === 'boolean'
      ? input.referencePec
      : AUDIT_CRITERIA.some((c) => c.critical && normalizeStatus(reference[c.key]) === 'incorrecto');
  const now = new Date().toISOString();
  const formulario = clip(input.formulario || ai.formulario || DEFAULT_FORMULARIO, 120);

  const approved = await listApprovedEntries();
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const caseRow = await client.query(
      `INSERT INTO learning_cases (id, audit_ref, chat_transcript, canal, formulario, tipo_gestion, gemini_criteria, reference_criteria,
         gemini_score, reference_score, gemini_pec, reference_pec, gemini_dictamen, reference_dictamen, split, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [
        caseId,
        ai.auditRef,
        ai.chatTranscript,
        ai.canal,
        formulario,
        features.tipoGestion,
        JSON.stringify(ai.criteria),
        JSON.stringify(reference),
        ai.score,
        typeof input.referenceScore === 'number' ? Math.max(0, Math.min(1, input.referenceScore)) : null,
        ai.pec,
        referencePec,
        ai.dictamen,
        input.referenceDictamen ? clip(input.referenceDictamen, 60) : null,
        assignSplit(caseId),
        input.actor
      ]
    );

    const entries: LearningEntry[] = [];
    for (const ch of changes) {
      const evidencia = clip(maskPII(String(ch.review.evidencia || '')), 1500);
      const entry: LearningEntry = {
        id: randomUUID(),
        caseId,
        criterio: ch.key,
        tipoResultado: deriveOutcomeType(ch.key, ch.status, Boolean(ch.review.excepcionAutorizada)),
        geminiStatus: ai.criteria[ch.key] || '',
        geminiObservacion: clip(ai.observaciones[ch.key], 1500),
        auditorStatus: ch.status,
        justificacion: clip(maskPII(String(ch.review.justificacion || '')), 2000),
        evidencia,
        reglaGlosario: clip(ch.review.reglaGlosario, 500),
        canal: ai.canal,
        formulario,
        tipoGestion: features.tipoGestion,
        chatExcerpt: excerptAround(ai.chatTranscript, evidencia),
        origen: 'auditor',
        estado: 'pendiente',
        version: 1,
        conflictoCon: [],
        patternKey: null,
        createdBy: input.actor,
        createdAt: now,
        updatedBy: input.actor,
        updatedAt: now,
        decidedBy: null,
        decidedAt: null,
        decisionNote: null
      };
      const conflicts = findConflicts(entry, approved);
      if (conflicts.length > 0) {
        entry.estado = 'observacion';
        entry.conflictoCon = conflicts;
      }
      await insertEntry(client, entry);
      await insertVersion(client, entry, 'crear', input.actor, conflicts.length ? 'Contradice aprendizajes aprobados: enviado a revisión.' : null);
      entries.push(entry);
    }
    await client.query('COMMIT');
    invalidateRetrievalCache();
    return { case: rowToCase(caseRow.rows[0]), entries };
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => null);
    if (err?.code === '23505') {
      throw new LearningError('Esta auditoría ya fue enviada a aprendizaje.', 409);
    }
    throw err;
  } finally {
    client.release();
  }
}

async function insertEntry(c: Pool | PoolClient, e: LearningEntry) {
  await c.query(
    `INSERT INTO learning_entries (id, case_id, criterio, tipo_resultado, gemini_status, gemini_observacion, auditor_status, justificacion,
       evidencia, regla_glosario, canal, formulario, tipo_gestion, chat_excerpt, origen, estado, version, conflicto_con, pattern_key,
       created_by, created_at, updated_by, updated_at, decided_by, decided_at, decision_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
    [
      e.id, e.caseId, e.criterio, e.tipoResultado, e.geminiStatus, e.geminiObservacion, e.auditorStatus, e.justificacion,
      e.evidencia, e.reglaGlosario, e.canal, e.formulario, e.tipoGestion, e.chatExcerpt, e.origen, e.estado, e.version,
      JSON.stringify(e.conflictoCon), e.patternKey, e.createdBy, e.createdAt, e.updatedBy, e.updatedAt, e.decidedBy, e.decidedAt, e.decisionNote
    ]
  );
}

async function writeEntry(c: Pool | PoolClient, e: LearningEntry) {
  await c.query(
    `UPDATE learning_entries SET tipo_resultado=$2, auditor_status=$3, justificacion=$4, evidencia=$5, regla_glosario=$6,
       estado=$7, version=$8, conflicto_con=$9, updated_by=$10, updated_at=$11, decided_by=$12, decided_at=$13, decision_note=$14
     WHERE id=$1`,
    [
      e.id, e.tipoResultado, e.auditorStatus, e.justificacion, e.evidencia, e.reglaGlosario, e.estado, e.version,
      JSON.stringify(e.conflictoCon), e.updatedBy, e.updatedAt, e.decidedBy, e.decidedAt, e.decisionNote
    ]
  );
}

export async function getEntry(id: string): Promise<LearningEntry | null> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM learning_entries WHERE id=$1', [id]);
  return rows[0] ? rowToEntry(rows[0]) : null;
}

export async function listEntries(limit = 5000): Promise<LearningEntry[]> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM learning_entries ORDER BY created_at DESC LIMIT $1', [limit]);
  return rows.map(rowToEntry);
}

export async function listCases(limit = 5000): Promise<LearningCase[]> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM learning_cases ORDER BY created_at DESC LIMIT $1', [limit]);
  return rows.map(rowToCase);
}

export async function getCase(id: string): Promise<LearningCase | null> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM learning_cases WHERE id=$1', [id]);
  return rows[0] ? rowToCase(rows[0]) : null;
}

/** Aprendizajes aprobados que pueden usarse: nunca los de casos del grupo de prueba. */
export async function listApprovedEntries(): Promise<LearningEntry[]> {
  await ensureLearningTables();
  const { rows } = await pool().query(
    `SELECT e.* FROM learning_entries e LEFT JOIN learning_cases c ON c.id = e.case_id
     WHERE e.estado = 'aprobado' AND (c.id IS NULL OR c.split = 'entrenamiento')`
  );
  return rows.map(rowToEntry);
}

let retrievalCache: { at: number; entries: LearningEntry[] } | null = null;
export const invalidateRetrievalCache = () => {
  retrievalCache = null;
};
/** Igual que listApprovedEntries pero con caché corta (se invalida en cada cambio en este servidor). */
export async function getApprovedForRetrieval(): Promise<LearningEntry[]> {
  if (retrievalCache && Date.now() - retrievalCache.at < 60_000) return retrievalCache.entries;
  const entries = await listApprovedEntries();
  retrievalCache = { at: Date.now(), entries };
  return entries;
}

export async function listVersions(entryId: string): Promise<LearningVersion[]> {
  await ensureLearningTables();
  const { rows } = await pool().query(
    'SELECT * FROM learning_entry_versions WHERE entry_id=$1 ORDER BY version ASC, id ASC',
    [entryId]
  );
  return rows.map((r: any) => ({
    entryId: r.entry_id,
    version: r.version,
    action: r.action,
    actor: r.actor,
    note: r.note,
    snapshot: r.snapshot,
    createdAt: iso(r.created_at)!
  }));
}

const CONTENT_FIELDS: (keyof LearningEntry)[] = ['auditorStatus', 'tipoResultado', 'justificacion', 'evidencia', 'reglaGlosario', 'estado'];

export function diffSnapshots(a: LearningEntry, b: LearningEntry) {
  return CONTENT_FIELDS.filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f])).map((f) => ({
    campo: f,
    antes: a[f],
    despues: b[f]
  }));
}

async function mutate(
  id: string,
  actor: string,
  action: string,
  note: string | null,
  fn: (e: LearningEntry) => void
): Promise<LearningEntry> {
  await ensureLearningTables();
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM learning_entries WHERE id=$1 FOR UPDATE', [id]);
    if (!rows[0]) throw new LearningError('Aprendizaje no encontrado.', 404);
    const e = rowToEntry(rows[0]);
    fn(e);
    e.version += 1;
    e.updatedBy = actor;
    e.updatedAt = new Date().toISOString();
    await writeEntry(client, e);
    await insertVersion(client, e, action, actor, note);
    await client.query('COMMIT');
    invalidateRetrievalCache();
    return e;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => null);
    throw err;
  } finally {
    client.release();
  }
}

export interface EntryPatch {
  auditorStatus?: string;
  justificacion?: string;
  evidencia?: string;
  reglaGlosario?: string;
  excepcionAutorizada?: boolean;
}

/** Editar vuelve el aprendizaje a "pendiente": hay que aprobarlo de nuevo. */
export async function updateEntry(id: string, patch: EntryPatch, actor: string): Promise<LearningEntry> {
  return mutate(id, actor, 'editar', null, (e) => {
    if (patch.auditorStatus !== undefined) e.auditorStatus = validateCriterionStatus(e.criterio, patch.auditorStatus);
    if (patch.excepcionAutorizada && CRITICAL_CRITERIA.has(e.criterio)) {
      throw new LearningError('No se puede marcar una excepción autorizada sobre un criterio PEC.');
    }
    if (patch.justificacion !== undefined) e.justificacion = clip(maskPII(String(patch.justificacion)), 2000);
    if (patch.evidencia !== undefined) e.evidencia = clip(maskPII(String(patch.evidencia)), 1500);
    if (patch.reglaGlosario !== undefined) e.reglaGlosario = clip(patch.reglaGlosario, 500);
    if (!e.justificacion) throw new LearningError('La justificación no puede quedar vacía.');
    e.tipoResultado = deriveOutcomeType(
      e.criterio,
      e.auditorStatus,
      patch.excepcionAutorizada ?? e.tipoResultado === 'excepcion_autorizada'
    );
    e.estado = 'pendiente';
    e.decidedBy = null;
    e.decidedAt = null;
    e.decisionNote = null;
  });
}

export type DecisionAction = 'aprobar' | 'rechazar' | 'observar' | 'desactivar' | 'reactivar';
const ACTION_TO_STATUS: Record<DecisionAction, LearningStatus> = {
  aprobar: 'aprobado',
  rechazar: 'rechazado',
  observar: 'observacion',
  desactivar: 'desactivado',
  reactivar: 'pendiente'
};

export const requireSecondApprover = () => String(process.env.LEARNING_REQUIRE_SECOND_APPROVER || '').toLowerCase() === 'true';

export async function decideEntry(id: string, action: DecisionAction, actor: string, note?: string): Promise<LearningEntry> {
  if (!(action in ACTION_TO_STATUS)) throw new LearningError('Acción no válida.');
  const approved = action === 'aprobar' ? await listApprovedEntries() : [];
  return mutate(id, actor, action, note ? clip(note, 1000) : null, (e) => {
    if (action === 'aprobar') {
      if (requireSecondApprover() && e.origen === 'auditor' && e.createdBy === actor) {
        throw new LearningError('Un aprendizaje tiene que aprobarlo otra persona (LEARNING_REQUIRE_SECOND_APPROVER).', 403);
      }
      const conflicts = e.origen === 'auditor' ? findConflicts(e, approved) : [];
      e.conflictoCon = conflicts;
      if (conflicts.length > 0 && !clip(note, 1000)) {
        throw new LearningError(
          'Este aprendizaje contradice otros ya aprobados para el mismo criterio en un contexto parecido. Para aprobarlo escribí una nota explicando por qué (o rechazá/desactivá el anterior).',
          409
        );
      }
    }
    if ((action === 'rechazar' || action === 'observar') && !clip(note, 1000)) {
      throw new LearningError('Escribí el motivo.');
    }
    e.estado = ACTION_TO_STATUS[action];
    e.decidedBy = actor;
    e.decidedAt = new Date().toISOString();
    e.decisionNote = note ? clip(note, 1000) : null;
  });
}

/** Vuelve al contenido de una versión anterior. Crea una versión nueva: el historial no se borra. */
export async function revertEntry(id: string, toVersion: number, actor: string): Promise<LearningEntry> {
  const versions = await listVersions(id);
  const target = versions.filter((v) => v.version === toVersion).pop();
  if (!target) throw new LearningError('Versión no encontrada.', 404);
  return mutate(id, actor, 'revertir', `Revertido a la versión ${toVersion}`, (e) => {
    const s = target.snapshot;
    e.auditorStatus = s.auditorStatus;
    e.tipoResultado = s.tipoResultado;
    e.justificacion = s.justificacion;
    e.evidencia = s.evidencia;
    e.reglaGlosario = s.reglaGlosario;
    e.estado = s.estado;
    e.conflictoCon = s.conflictoCon || [];
    e.decidedBy = s.decidedBy;
    e.decidedAt = s.decidedAt;
    e.decisionNote = s.decisionNote;
  });
}

export async function setCaseSplit(caseId: string, split: CaseSplit): Promise<LearningCase> {
  if (split !== 'entrenamiento' && split !== 'prueba') throw new LearningError('Grupo no válido.');
  await ensureLearningTables();
  const { rows } = await pool().query('UPDATE learning_cases SET split=$2 WHERE id=$1 RETURNING *', [caseId, split]);
  if (!rows[0]) throw new LearningError('Caso no encontrado.', 404);
  invalidateRetrievalCache();
  return rowToCase(rows[0]);
}

/** Crea sugerencias pendientes para los errores repetidos que todavía no tienen una. La IA no las aprueba: queda para Calidad. */
export async function createSuggestions(patterns: RecurringPattern[], actor: string): Promise<LearningEntry[]> {
  await ensureLearningTables();
  const { rows } = await pool().query(
    `SELECT pattern_key FROM learning_entries WHERE origen='sugerencia_sistema' AND pattern_key IS NOT NULL`
  );
  const existing = new Set(rows.map((r: any) => r.pattern_key));
  const created: LearningEntry[] = [];
  for (const p of patterns) {
    if (existing.has(p.patternKey)) continue;
    const now = new Date().toISOString();
    const e: LearningEntry = {
      id: randomUUID(),
      caseId: null,
      criterio: p.criterio,
      tipoResultado: deriveOutcomeType(p.criterio, p.auditorStatus),
      geminiStatus: p.geminiStatus,
      geminiObservacion: '',
      auditorStatus: p.auditorStatus,
      justificacion: suggestionText(p),
      evidencia: '',
      reglaGlosario: '',
      canal: p.canal,
      formulario: DEFAULT_FORMULARIO,
      tipoGestion: 'otra',
      chatExcerpt: '',
      origen: 'sugerencia_sistema',
      estado: 'pendiente',
      version: 1,
      conflictoCon: p.entryIds,
      patternKey: p.patternKey,
      createdBy: actor,
      createdAt: now,
      updatedBy: actor,
      updatedAt: now,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null
    };
    await insertEntry(pool(), e);
    await insertVersion(pool(), e, 'sugerir', actor, `Basado en ${p.count} correcciones`);
    created.push(e);
  }
  return created;
}

// ---------------------------------------------------------------------------
// Banco de evaluación
// ---------------------------------------------------------------------------
export interface EvalRunRecord {
  id: string;
  status: 'corriendo' | 'completado' | 'fallido' | 'pendiente_sin_ia';
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
  config: Record<string, unknown>;
  metrics: unknown;
  perCase: unknown;
  error: string | null;
}

export async function saveEvalRun(r: EvalRunRecord): Promise<void> {
  await ensureLearningTables();
  await pool().query(
    `INSERT INTO learning_eval_runs (id, status, created_by, created_at, finished_at, config, metrics, per_case, error)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET status=$2, finished_at=$5, metrics=$7, per_case=$8, error=$9`,
    [r.id, r.status, r.createdBy, r.createdAt, r.finishedAt, JSON.stringify(r.config), r.metrics ? JSON.stringify(r.metrics) : null, r.perCase ? JSON.stringify(r.perCase) : null, r.error]
  );
}

export async function listEvalRuns(limit = 30): Promise<EvalRunRecord[]> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT * FROM learning_eval_runs ORDER BY created_at DESC LIMIT $1', [limit]);
  return rows.map((r: any) => ({
    id: r.id,
    status: r.status,
    createdBy: r.created_by,
    createdAt: iso(r.created_at)!,
    finishedAt: iso(r.finished_at),
    config: r.config,
    metrics: r.metrics,
    perCase: r.per_case,
    error: r.error
  }));
}

// ---------------------------------------------------------------------------
// Importación de auditorías de Calidad desde planilla (learning_imports).
// Cada fila queda "pendiente" hasta que se consigue el chat (Botmaker o columna
// de texto), la IA lo audita y se crea el caso de aprendizaje comparando con Calidad.
// ---------------------------------------------------------------------------
export type ImportEstado = 'pendiente' | 'procesando' | 'procesado' | 'sin_chat' | 'error';

export interface ImportRecord {
  id: string;
  batchId: string;
  fileName: string;
  rowNumber: number;
  link: string | null;
  hasTranscript: boolean;
  meta: Record<string, string>;
  referenceCriteria: Record<string, string>;
  referenceObservaciones: Record<string, string>;
  referencePec: boolean | null;
  warnings: string[];
  estado: ImportEstado;
  error: string | null;
  attempts: number;
  auditRef: string | null;
  caseId: string | null;
  createdBy: string;
  createdAt: string;
  processedAt: string | null;
}

const toImport = (r: any): ImportRecord => ({
  id: r.id,
  batchId: r.batch_id,
  fileName: r.file_name,
  rowNumber: r.row_number,
  link: r.link,
  hasTranscript: Boolean(r.transcript),
  meta: r.meta || {},
  referenceCriteria: r.reference_criteria || {},
  referenceObservaciones: r.reference_observaciones || {},
  referencePec: r.reference_pec,
  warnings: r.warnings || [],
  estado: r.estado,
  error: r.error,
  attempts: r.attempts,
  auditRef: r.audit_ref,
  caseId: r.case_id,
  createdBy: r.created_by,
  createdAt: iso(r.created_at)!,
  processedAt: iso(r.processed_at)
});

export interface NewImportRow {
  rowNumber: number;
  link: string | null;
  transcript: string | null;
  meta: Record<string, string>;
  referenceCriteria: Record<string, string>;
  referenceObservaciones: Record<string, string>;
  referencePec: boolean;
  warnings: string[];
}

/** Guarda las filas válidas. Las que repiten un link ya importado se devuelven aparte. */
export async function saveImportRows(
  batchId: string,
  fileName: string,
  rows: NewImportRow[],
  actor: string
): Promise<{ inserted: number; duplicates: { rowNumber: number; link: string }[] }> {
  await ensureLearningTables();
  const duplicates: { rowNumber: number; link: string }[] = [];
  let inserted = 0;
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    for (const r of rows) {
      const res = await client.query(
        `INSERT INTO learning_imports (id, batch_id, file_name, row_number, link, transcript, meta, reference_criteria,
           reference_observaciones, reference_pec, warnings, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (link) WHERE link IS NOT NULL DO NOTHING`,
        [
          randomUUID(), batchId, clip(fileName, 200), r.rowNumber, r.link, r.transcript,
          JSON.stringify(r.meta), JSON.stringify(r.referenceCriteria), JSON.stringify(r.referenceObservaciones),
          r.referencePec, JSON.stringify(r.warnings), actor
        ]
      );
      if (res.rowCount === 0) duplicates.push({ rowNumber: r.rowNumber, link: r.link || '' });
      else inserted++;
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => null);
    throw err;
  } finally {
    client.release();
  }
  return { inserted, duplicates };
}

export async function listImports(opts: { estado?: string; limit?: number } = {}): Promise<ImportRecord[]> {
  await ensureLearningTables();
  const limit = Math.max(1, Math.min(2000, opts.limit || 300));
  const { rows } = opts.estado
    ? await pool().query('SELECT * FROM learning_imports WHERE estado = $1 ORDER BY created_at DESC, row_number LIMIT $2', [opts.estado, limit])
    : await pool().query('SELECT * FROM learning_imports ORDER BY created_at DESC, row_number LIMIT $1', [limit]);
  return rows.map(toImport);
}

export async function importSummary(): Promise<Record<string, number>> {
  await ensureLearningTables();
  const { rows } = await pool().query('SELECT estado, count(*)::int AS n FROM learning_imports GROUP BY estado');
  return Object.fromEntries(rows.map((r: any) => [r.estado, r.n]));
}

/** Toma hasta `max` filas para procesar y las marca "procesando" (evita procesarlas dos veces). */
export async function claimImportsForProcessing(max: number, includeFailed: boolean) {
  await ensureLearningTables();
  const estados = includeFailed ? ['pendiente', 'sin_chat', 'error'] : ['pendiente'];
  const { rows } = await pool().query(
    `UPDATE learning_imports SET estado = 'procesando', attempts = attempts + 1
       WHERE id IN (SELECT id FROM learning_imports WHERE estado = ANY($1) ORDER BY created_at, row_number LIMIT $2 FOR UPDATE SKIP LOCKED)
     RETURNING *`,
    [estados, Math.max(1, Math.min(200, max))]
  );
  return rows.map((r: any) => ({ ...toImport(r), transcript: r.transcript as string | null }));
}

export async function finishImport(
  id: string,
  patch: { estado: ImportEstado; error?: string | null; auditRef?: string | null; caseId?: string | null }
): Promise<void> {
  await pool().query(
    `UPDATE learning_imports SET estado = $2, error = $3, audit_ref = COALESCE($4, audit_ref), case_id = COALESCE($5, case_id),
       processed_at = now() WHERE id = $1`,
    [id, patch.estado, patch.error ? clip(patch.error, 500) : null, patch.auditRef || null, patch.caseId || null]
  );
}

/** Filas que quedaron "procesando" por un reinicio del servidor vuelven a "pendiente". */
export async function resetStuckImports(): Promise<number> {
  await ensureLearningTables();
  const res = await pool().query(`UPDATE learning_imports SET estado = 'pendiente' WHERE estado = 'procesando'`);
  return res.rowCount || 0;
}

export async function deleteImport(id: string): Promise<boolean> {
  await ensureLearningTables();
  const res = await pool().query(`DELETE FROM learning_imports WHERE id = $1 AND estado <> 'procesado'`, [id]);
  return (res.rowCount || 0) > 0;
}

/**
 * Decisiones de Calidad para el perfil humano (src/learning/humanProfile.ts):
 * las filas importadas de planillas (con sus observaciones) más los casos revisados
 * a mano en la app. Excluye lo que está en el grupo de prueba, para que el banco de
 * pruebas siga midiendo con casos que la IA no vio, y no cuenta dos veces una fila
 * importada que ya se convirtió en caso.
 */
export async function listHumanReferenceRows(): Promise<{ criteria: Record<string, string>; observaciones: Record<string, string> }[]> {
  await ensureLearningTables();
  const { rows } = await pool().query(
    `SELECT i.reference_criteria AS criteria, i.reference_observaciones AS observaciones
       FROM learning_imports i LEFT JOIN learning_cases c ON c.id = i.case_id
      WHERE c.id IS NULL OR c.split <> 'prueba'
     UNION ALL
     SELECT c.reference_criteria AS criteria, '{}'::jsonb AS observaciones
       FROM learning_cases c
      WHERE c.split <> 'prueba'
        AND NOT EXISTS (SELECT 1 FROM learning_imports i WHERE i.case_id = c.id)`
  );
  return rows.map((r: any) => ({ criteria: r.criteria || {}, observaciones: r.observaciones || {} }));
}
