import { sql } from 'drizzle-orm';
import { migrateAllTenants } from '../migrate';
import { rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '02-migrate', title: 'マイグレーションの適用（全テナント）' };

export async function run({ db, tenant, log }: StepContext) {
  // migrations/ の SQL を、テナント DB すべてに Drizzle の migrate() で適用する（CLI 不要）
  const results = await migrateAllTenants(log);
  const failed = results.filter((r) => !r.ok).map((r) => r.database);
  if (failed.length) throw new Error(`マイグレーションに失敗したテナント DB: ${failed.join(', ')}`);

  // 適用結果を、選択中テナントの DDL で確認する
  const tables: Record<string, string> = {};
  for (const table of ['users', 'posts', 'comments', 'events']) {
    const [row] = await rows<{ 'Create Table': string }>(db, sql.raw(`SHOW CREATE TABLE \`${table}\``));
    tables[table] = row['Create Table'];
  }
  return { tenant, migrations: results.map(({ database, ok }) => ({ database, ok })), tables };
}
