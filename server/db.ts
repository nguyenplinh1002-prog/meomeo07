import postgres from 'postgres';
import type { Sql } from 'postgres';

let cachedSql: Sql | null = null;

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && url.length > 0);
}

/**
 * Direct server-side Postgres client connected via DATABASE_URL
 * (Supabase Transaction Pooler on port 6543, prepared statements disabled).
 */
export function getDb(): Sql {
  if (cachedSql) {
    return cachedSql;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('Chưa cấu hình biến môi trường DATABASE_URL trên server.');
  }

  cachedSql = postgres(databaseUrl, {
    prepare: false,
    max: 10,
    idle_timeout: 20,
    connect_timeout: 15,
  });

  return cachedSql;
}
