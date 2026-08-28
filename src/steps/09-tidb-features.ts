import { desc, sql } from 'drizzle-orm';
import { events } from '../db/schema';
import { rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '09-tidb-features', title: 'TiDB 固有機能（AUTO_RANDOM / TTL / JSON 生成列）' };

export async function run({ db, log }: StepContext) {
  const [eventsDdl] = await rows<{ 'Create Table': string }>(db, sql`SHOW CREATE TABLE \`events\``);
  const ddl = eventsDdl['Create Table'];

  // --- AUTO_RANDOM: events.id は連番ではなく、上位 5 ビットにシャード値が入る 64bit 整数。
  //     連続 INSERT が同じ Region に集中しない（書き込みホットスポット回避） ---
  const ids = await db
    .select({ id: events.id, shard: sql<bigint>`${events.id} >> 58` })
    .from(events)
    .orderBy(desc(events.createdAt))
    .limit(5);
  log(`AUTO_RANDOM: ${/AUTO_RANDOM\([^)]*\)/.exec(ddl)?.[0]} 直近の id とシャード値 → ${ids.map((r) => `${r.id}(shard=${r.shard})`).join(', ')}`);

  // --- TTL: events は created_at + 7 日で自動削除される。ジョブの状態はシステムテーブルで見える ---
  const ttlStatus = await rows<{ last_job_finish_time: Date | null; last_job_summary: string | null }>(db, sql`
    SELECT s.last_job_finish_time, s.last_job_summary
      FROM mysql.tidb_ttl_table_status s
      JOIN information_schema.tables t ON t.TIDB_TABLE_ID = s.table_id
     WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_NAME = 'events'
  `);
  log(`TTL: ${/TTL=[^ ]+ \+ INTERVAL [^ ]+ [A-Z]+/.exec(ddl)?.[0]} ジョブ最終完了: ${ttlStatus[0]?.last_job_finish_time ?? '(未実行)'}`);

  // --- JSON + 生成列インデックス: WHERE plan = ? が idx_users_plan の IndexRangeScan になる ---
  const plan = await rows<Record<string, unknown>>(db, sql`EXPLAIN SELECT id, name FROM users WHERE plan = 'pro'`);
  const usesIndex = plan.some((row) => Object.values(row).some((v) => String(v).includes('idx_users_plan')));
  log(`生成列インデックス: EXPLAIN で idx_users_plan が${usesIndex ? '使われている' : '使われていない'}`);

  return {
    eventsDdl: ddl,
    autoRandom: { recentIds: ids },
    ttl: { status: ttlStatus[0] ?? null },
    generatedColumn: { usesIndex, explain: plan },
  };
}
