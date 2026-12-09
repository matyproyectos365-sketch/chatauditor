// Tablas base de AuditIA (src/db/schema.ts), para que una base NUEVA y vacía funcione
// sin correr drizzle-kit: por ejemplo el primer arranque en Render.
//
// Generado con `npx drizzle-kit export` a partir de schema.ts y vuelto idempotente
// (IF NOT EXISTS / control de constraints): correrlo sobre una base existente no cambia nada.
// app_users y app_sessions las crea src/db/appUsers.ts; las de aprendizaje, src/db/learningStore.ts.
// tests/baseSchema.test.ts falla si schema.ts suma una tabla o columna que no está acá.
import { sql } from 'drizzle-orm';
import { db } from './index.ts';

export const BASE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS "audits" (
	"id" serial PRIMARY KEY NOT NULL,
	"external_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"operador_auditado" text NOT NULL,
	"fecha_conversacion" text NOT NULL,
	"hora_conversacion" text NOT NULL,
	"canal_auditado" text NOT NULL,
	"motivo_auditoria" text NOT NULL,
	"empresa_auditora" text NOT NULL,
	"auditor" text NOT NULL,
	"dni_cliente" text DEFAULT '' NOT NULL,
	"link_conversacion" text DEFAULT '' NOT NULL,
	"overall_score" double precision DEFAULT 1 NOT NULL,
	"tuvo_critico" text DEFAULT 'No' NOT NULL,
	"figura_en_sistemas" text DEFAULT 'Sí' NOT NULL,
	"riesgo_churn" text DEFAULT 'Bajo' NOT NULL,
	"cliente_perdido" boolean DEFAULT false NOT NULL,
	"source_type" text DEFAULT 'TEXT' NOT NULL,
	"llm_provider_used" text,
	"error_critico" jsonb NOT NULL,
	"metrics_summary" jsonb,
	"full_audit" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "autonomous_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"trigger" text NOT NULL,
	"provider_used" text NOT NULL,
	"total_daily_pool" integer DEFAULT 0 NOT NULL,
	"calculated_daily_quota" integer DEFAULT 0 NOT NULL,
	"sampled_count" integer DEFAULT 0 NOT NULL,
	"audited_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"source_note" text DEFAULT '' NOT NULL,
	"items" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "daily_ai_spend" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"date_key" text NOT NULL,
	"spent_usd" double precision DEFAULT 0 NOT NULL,
	"audits_count" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "knowledge_backups" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"version" text DEFAULT '1.0' NOT NULL,
	"source_engine" text DEFAULT 'gemini' NOT NULL,
	"audits_analyzed_count" integer DEFAULT 0 NOT NULL,
	"avg_historical_score_pct" double precision DEFAULT 0 NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "monthly_churn_overrides" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"month_key" text NOT NULL,
	"clientes_en_el_mes" integer NOT NULL,
	"clientes_perdidos_mes" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "training_examples" (
	"id" serial PRIMARY KEY NOT NULL,
	"external_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"title" text NOT NULL,
	"canal_auditado" text NOT NULL,
	"verdict" text NOT NULL,
	"category" text NOT NULL,
	"chat_transcript" text NOT NULL,
	"what_is_ok" text DEFAULT '' NOT NULL,
	"what_is_not_ok" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"source_type" text DEFAULT 'TEXT' NOT NULL,
	"learning_feedback" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);

CREATE TABLE IF NOT EXISTS "workspace_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"glossary_text" text NOT NULL,
	"promos_text" text NOT NULL,
	"keyword_rigidity" jsonb NOT NULL,
	"llm_provider" text DEFAULT 'gemini' NOT NULL,
	"fallback_to_gemini" boolean DEFAULT true NOT NULL,
	"inject_learned_backup" boolean DEFAULT true NOT NULL,
	"max_daily_budget_usd" double precision DEFAULT 5 NOT NULL,
	"autonomous_config" jsonb,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_settings_user_id_unique" UNIQUE("user_id")
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audits_user_id_users_id_fk') THEN
    ALTER TABLE "audits" ADD CONSTRAINT "audits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'autonomous_runs_user_id_users_id_fk') THEN
    ALTER TABLE "autonomous_runs" ADD CONSTRAINT "autonomous_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_ai_spend_user_id_users_id_fk') THEN
    ALTER TABLE "daily_ai_spend" ADD CONSTRAINT "daily_ai_spend_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_backups_user_id_users_id_fk') THEN
    ALTER TABLE "knowledge_backups" ADD CONSTRAINT "knowledge_backups_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'monthly_churn_overrides_user_id_users_id_fk') THEN
    ALTER TABLE "monthly_churn_overrides" ADD CONSTRAINT "monthly_churn_overrides_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'training_examples_user_id_users_id_fk') THEN
    ALTER TABLE "training_examples" ADD CONSTRAINT "training_examples_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_settings_user_id_users_id_fk') THEN
    ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "audits_user_external_idx" ON "audits" USING btree ("user_id","external_id");

CREATE UNIQUE INDEX IF NOT EXISTS "spend_user_date_idx" ON "daily_ai_spend" USING btree ("user_id","date_key");

CREATE UNIQUE INDEX IF NOT EXISTS "churn_user_month_idx" ON "monthly_churn_overrides" USING btree ("user_id","month_key");

CREATE UNIQUE INDEX IF NOT EXISTS "training_user_external_idx" ON "training_examples" USING btree ("user_id","external_id");
`;

let ready: Promise<void> | null = null;

export function ensureBaseSchema(): Promise<void> {
  if (!ready) {
    ready = db
      .execute(sql.raw(BASE_SCHEMA_SQL))
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}
