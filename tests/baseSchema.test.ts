// Base nueva y vacía (primer arranque en Render): las tablas de schema.ts se crean solas,
// correrlo dos veces no rompe nada, y si schema.ts cambia sin regenerar baseSchema.ts falla.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { hasDb } from './helpers.ts';
import * as schema from '../src/db/schema.ts';
import { BASE_SCHEMA_SQL } from '../src/db/baseSchema.ts';

const skip = !hasDb() && 'Sin PostgreSQL configurado';
const freshDb = `${process.env.SQL_DB_NAME}_fresh`;
const conn = (database: string) =>
  new Client({ host: process.env.SQL_HOST, user: process.env.SQL_USER, password: process.env.SQL_PASSWORD, database });

let client: Client;

before(async () => {
  if (skip) return;
  const admin = conn(String(process.env.SQL_DB_NAME));
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${freshDb}"`);
  await admin.query(`CREATE DATABASE "${freshDb}"`);
  await admin.end();
  client = conn(freshDb);
  await client.connect();
});

after(async () => {
  if (skip) return;
  await client.end();
  const admin = conn(String(process.env.SQL_DB_NAME));
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${freshDb}"`);
  await admin.end();
});

test('base vacía: crea todas las tablas de schema.ts con todas sus columnas, y es idempotente', { skip }, async () => {
  await client.query(BASE_SCHEMA_SQL);
  await client.query(BASE_SCHEMA_SQL); // segunda vez: no debe fallar

  const tables = Object.values(schema)
    .filter((t: any) => t && typeof t === 'object' && Symbol.for('drizzle:IsDrizzleTable') in t)
    .map((t) => getTableConfig(t as PgTable))
    // app_users y app_sessions las crea src/db/appUsers.ts.
    .filter((cfg) => !cfg.name.startsWith('app_'));
  assert.ok(tables.length >= 8, `tablas encontradas en schema.ts: ${tables.length}`);

  for (const cfg of tables) {
    const { rows } = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [cfg.name]
    );
    const have = new Set(rows.map((r: any) => r.column_name));
    assert.ok(have.size > 0, `falta la tabla ${cfg.name}: regenerá src/db/baseSchema.ts`);
    for (const col of cfg.columns) assert.ok(have.has(col.name), `falta ${cfg.name}.${col.name}: regenerá src/db/baseSchema.ts`);
  }

  // Las restricciones únicas que usa el código para "insertar o actualizar" existen.
  const { rows: idx } = await client.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`);
  const names = idx.map((r: any) => r.indexname);
  for (const n of ['audits_user_external_idx', 'training_user_external_idx', 'spend_user_date_idx', 'churn_user_month_idx']) {
    assert.ok(names.includes(n), `falta el índice ${n}`);
  }
});
