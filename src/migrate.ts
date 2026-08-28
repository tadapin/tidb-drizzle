import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { createDb } from './db/client';
import { loadEnv, tenantDatabase, tenants } from './env';

export interface MigrateResult {
  tenant: string;
  database: string;
  ok: boolean;
  error?: string;
}

/**
 * 全テナント DB に migrations/ の SQL を適用する。
 * Drizzle の migrator はライブラリ関数なので、CLI を起動せずアプリ内から呼べる。
 * 適用済みの記録は各 DB の __drizzle_migrations テーブルに残る。
 */
export async function migrateAllTenants(log: (line: string) => void = console.log): Promise<MigrateResult[]> {
  loadEnv();
  const results: MigrateResult[] = [];
  for (const tenant of tenants()) {
    const database = tenantDatabase(tenant);
    const { db, pool } = createDb(database);
    try {
      log(`[${database}] migrate を実行します`);
      await migrate(db, { migrationsFolder: resolve(process.cwd(), 'migrations') });
      log(`[${database}] 適用済み`);
      results.push({ tenant, database, ok: true });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      log(`[${database}] 失敗: ${error}`);
      results.push({ tenant, database, ok: false, error });
    } finally {
      await pool.promise().end();
    }
  }
  return results;
}

if (require.main === module) {
  migrateAllTenants().then((results) => {
    if (results.some((r) => !r.ok)) process.exit(1);
  });
}
