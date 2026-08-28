import { sql } from 'drizzle-orm';
import { POOL_CONNECTION_LIMIT, rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '07-pooling', title: 'コネクションプーリング' };

export async function run({ db, dbs, log }: StepContext) {
  // 同時に 20 クエリを投げても、使われる接続はプール上限 (connectionLimit) 以下に収まる
  const requests = 20;
  const started = Date.now();
  const results = await Promise.all(
    Array.from({ length: requests }, () => rows<{ id: bigint }>(db, sql`SELECT CONNECTION_ID() AS id`)),
  );
  const connectionIds = [...new Set(results.map(([r]) => r.id.toString()))];
  log(`${requests} クエリを ${Date.now() - started}ms で実行、使われた接続は ${connectionIds.length} 本（上限 ${POOL_CONNECTION_LIMIT}）`);

  // 逐次実行では、プールに残っている接続が順に使い回される（新しい接続は張られない）
  const sequential = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const [r] = await rows<{ id: bigint }>(db, sql`SELECT CONNECTION_ID() AS id`);
    sequential.add(r.id.toString());
  }
  const totalDistinct = new Set([...connectionIds, ...sequential]).size;
  log(`逐次 5 クエリで使われた接続: ${sequential.size} 本。ここまで合計 ${totalDistinct} 本（上限 ${POOL_CONNECTION_LIMIT} を超えない）`);

  return {
    requests,
    connectionLimit: POOL_CONNECTION_LIMIT,
    concurrentConnections: connectionIds.length,
    sequentialConnections: sequential.size,
    totalDistinctConnections: totalDistinct,
    // テナントごとに独立したプールを持つ。生成済みのプール（= 接続したことのある DB）一覧
    pools: dbs.openDatabases,
  };
}
