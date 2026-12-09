import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    // DATABASE_URL (Render, Neon, etc.) tiene prioridad sobre SQL_HOST/SQL_USER/...
    // SSL: si la URL trae ?sslmode=require lo maneja pg; DATABASE_SSL=true lo fuerza.
    const url = process.env.DATABASE_URL?.trim();
    const forceSsl = String(process.env.DATABASE_SSL || '').toLowerCase() === 'true';
    global._postgresPool = new Pool(
      url
        ? { connectionString: url, ssl: forceSsl ? true : undefined, max: 10, connectionTimeoutMillis: 15000 }
        : {
            host: process.env.SQL_HOST,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            ssl: forceSsl ? true : undefined,
            max: 10,
            connectionTimeoutMillis: 15000
          }
    );

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
