import { sql } from 'drizzle-orm';
import { posts, users } from '../db/schema';
import { tenantDatabase, tenants } from '../env';
import { rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '10-tenant-isolation', title: 'テナント分離（テナント別データベース）' };

export async function run({ dbs, tenant, log }: StepContext) {
  // 選択中テナントにだけ 1 ユーザー追加し、全テナントの件数を比べる
  const suffix = Date.now().toString(36);
  await dbs.forTenant(tenant).insert(users).values({ name: `テナント確認 ${suffix}`, email: `isolation-${suffix}@example.com` });
  log(`${tenantDatabase(tenant)} にユーザーを 1 件追加`);

  const counts = [] as { tenant: string; database: string; users: number; posts: number }[];
  for (const t of tenants()) {
    // DbService はテナントごとに別の Drizzle インスタンス（別プール、別 DB）を返す
    const db = dbs.forTenant(t);
    const [row] = await rows<{ database: string }>(db, sql`SELECT DATABASE() AS \`database\``);
    counts.push({ tenant: t, database: row.database, users: await db.$count(users), posts: await db.$count(posts) });
  }
  counts.forEach((c) => log(`${c.tenant} (${c.database}): users=${c.users} posts=${c.posts}`));

  return { current: tenant, counts };
}
