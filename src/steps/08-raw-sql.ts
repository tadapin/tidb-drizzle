import { sql } from 'drizzle-orm';
import { rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '08-raw-sql', title: '生 SQL（パラメータ付き）' };

export async function run({ db, log }: StepContext) {
  const plan = 'free'; // 06-transaction で登録したユーザーの plan

  // sql タグの ${} はプレースホルダになるので SQL インジェクションにならない
  const summary = await rows<{ name: string; posts: number; comments: number }>(db, sql`
    SELECT u.name,
           COUNT(DISTINCT p.id) AS posts,
           COUNT(c.id)          AS comments
      FROM users u
      LEFT JOIN posts p    ON p.user_id = u.id
      LEFT JOIN comments c ON c.post_id = p.id
     WHERE u.plan = ${plan}
     GROUP BY u.id, u.name
     ORDER BY u.id DESC
     LIMIT 5
  `);
  log(`plan='${plan}' のユーザー別集計: ${summary.length} 行`);

  // 更新系も同じ execute。結果は mysql2 の ResultSetHeader
  const [affected] = await db.execute(sql`
    UPDATE posts SET published = true WHERE published = false AND created_at < NOW()
  `);
  log(`未公開の投稿 ${(affected as { affectedRows: number }).affectedRows} 件を公開に更新`);

  // TiDB 固有の情報も生 SQL で取れる（例: 現在のトランザクションモード）
  const [mode] = await rows<{ mode: string }>(db, sql`SELECT @@tidb_txn_mode AS mode`);
  log(`tidb_txn_mode = ${mode.mode || 'pessimistic (default)'}`);

  return { summary, affectedRows: (affected as { affectedRows: number }).affectedRows, txnMode: mode.mode };
}
