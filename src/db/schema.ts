import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
});

export const audits = pgTable(
  'audits',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    operadorAuditado: text('operador_auditado').notNull(),
    fechaConversacion: text('fecha_conversacion').notNull(),
    horaConversacion: text('hora_conversacion').notNull(),
    canalAuditado: text('canal_auditado').notNull(),
    motivoAuditoria: text('motivo_auditoria').notNull(),
    empresaAuditora: text('empresa_auditora').notNull(),
    auditor: text('auditor').notNull(),
    dniCliente: text('dni_cliente').notNull().default(''),
    linkConversacion: text('link_conversacion').notNull().default(''),
    overallScore: doublePrecision('overall_score').notNull().default(1),
    tuvoCritico: text('tuvo_critico').notNull().default('No'),
    figuraEnSistemas: text('figura_en_sistemas').notNull().default('Sí'),
    riesgoChurn: text('riesgo_churn').notNull().default('Bajo'),
    clientePerdido: boolean('cliente_perdido').notNull().default(false),
    sourceType: text('source_type').notNull().default('TEXT'),
    llmProviderUsed: text('llm_provider_used'),
    errorCritico: jsonb('error_critico').notNull(),
    metricsSummary: jsonb('metrics_summary'),
    fullAudit: jsonb('full_audit'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (table) => [uniqueIndex('audits_user_external_idx').on(table.userId, table.externalId)]
);

export const trainingExamples = pgTable(
  'training_examples',
  {
    id: serial('id').primaryKey(),
    externalId: text('external_id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    canalAuditado: text('canal_auditado').notNull(),
    verdict: text('verdict').notNull(),
    category: text('category').notNull(),
    chatTranscript: text('chat_transcript').notNull(),
    whatIsOk: text('what_is_ok').notNull().default(''),
    whatIsNotOk: text('what_is_not_ok').notNull().default(''),
    active: boolean('active').notNull().default(true),
    sourceType: text('source_type').notNull().default('TEXT'),
    // Estados por criterio de la IA y del auditor + correcciones (autoaprendizaje y medición).
    learningFeedback: jsonb('learning_feedback'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (table) => [uniqueIndex('training_user_external_idx').on(table.userId, table.externalId)]
);

export const workspaceSettings = pgTable('workspace_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  glossaryText: text('glossary_text').notNull(),
  promosText: text('promos_text').notNull(),
  keywordRigidity: jsonb('keyword_rigidity').notNull(),
  llmProvider: text('llm_provider').notNull().default('gemini'),
  fallbackToGemini: boolean('fallback_to_gemini').notNull().default(true),
  injectLearnedBackup: boolean('inject_learned_backup').notNull().default(true),
  maxDailyBudgetUsd: doublePrecision('max_daily_budget_usd').notNull().default(5),
  autonomousConfig: jsonb('autonomous_config'),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
});

export const knowledgeBackups = pgTable('knowledge_backups', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  version: text('version').notNull().default('1.0'),
  sourceEngine: text('source_engine').notNull().default('gemini'),
  auditsAnalyzedCount: integer('audits_analyzed_count').notNull().default(0),
  avgHistoricalScorePct: doublePrecision('avg_historical_score_pct').notNull().default(0),
  snapshot: jsonb('snapshot').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
});

export const monthlyChurnOverrides = pgTable(
  'monthly_churn_overrides',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    monthKey: text('month_key').notNull(),
    clientesEnElMes: integer('clientes_en_el_mes').notNull(),
    clientesPerdidosMes: integer('clientes_perdidos_mes').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (table) => [uniqueIndex('churn_user_month_idx').on(table.userId, table.monthKey)]
);

export const autonomousRuns = pgTable('autonomous_runs', {
  id: serial('id').primaryKey(),
  runId: text('run_id').notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  trigger: text('trigger').notNull(),
  providerUsed: text('provider_used').notNull(),
  totalDailyPool: integer('total_daily_pool').notNull().default(0),
  calculatedDailyQuota: integer('calculated_daily_quota').notNull().default(0),
  sampledCount: integer('sampled_count').notNull().default(0),
  auditedCount: integer('audited_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  sourceNote: text('source_note').notNull().default(''),
  items: jsonb('items').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
});

export const dailyAiSpend = pgTable(
  'daily_ai_spend',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    dateKey: text('date_key').notNull(),
    spentUsd: doublePrecision('spent_usd').notNull().default(0),
    auditsCount: integer('audits_count').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull()
  },
  (table) => [uniqueIndex('spend_user_date_idx').on(table.userId, table.dateKey)]
);

export const usersRelations = relations(users, ({ many, one }) => ({
  audits: many(audits),
  trainingExamples: many(trainingExamples),
  settings: one(workspaceSettings),
  knowledgeBackups: many(knowledgeBackups),
  monthlyChurnOverrides: many(monthlyChurnOverrides),
  autonomousRuns: many(autonomousRuns),
  dailyAiSpend: many(dailyAiSpend)
}));

export const auditsRelations = relations(audits, ({ one }) => ({
  owner: one(users, {
    fields: [audits.userId],
    references: [users.id]
  })
}));

export const trainingExamplesRelations = relations(trainingExamples, ({ one }) => ({
  owner: one(users, {
    fields: [trainingExamples.userId],
    references: [users.id]
  })
}));

export const workspaceSettingsRelations = relations(workspaceSettings, ({ one }) => ({
  owner: one(users, {
    fields: [workspaceSettings.userId],
    references: [users.id]
  })
}));

export const knowledgeBackupsRelations = relations(knowledgeBackups, ({ one }) => ({
  owner: one(users, {
    fields: [knowledgeBackups.userId],
    references: [users.id]
  })
}));

export const monthlyChurnOverridesRelations = relations(monthlyChurnOverrides, ({ one }) => ({
  owner: one(users, {
    fields: [monthlyChurnOverrides.userId],
    references: [users.id]
  })
}));

export const autonomousRunsRelations = relations(autonomousRuns, ({ one }) => ({
  owner: one(users, {
    fields: [autonomousRuns.userId],
    references: [users.id]
  })
}));

export const dailyAiSpendRelations = relations(dailyAiSpend, ({ one }) => ({
  owner: one(users, {
    fields: [dailyAiSpend.userId],
    references: [users.id]
  })
}));

// Usuarios habilitados y su rol. Se cargan por mail desde la pantalla
// "Usuarios" antes de que la persona inicie sesión por primera vez.
export const appUsers = pgTable('app_users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  role: text('role').notNull().default('lector'),
  active: boolean('active').notNull().default(true),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at'),
  // Login propio (usuario + contraseña). El campo email guarda el nombre de usuario.
  passwordHash: text('password_hash'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until')
});

export const appSessions = pgTable('app_sessions', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: integer('user_id')
    .notNull()
    .references(() => appUsers.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  ip: text('ip'),
  userAgent: text('user_agent')
});
