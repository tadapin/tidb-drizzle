import { provision } from '../provision';
import type { StepContext } from './types';

export const meta = { id: '00-provision', title: 'TiDB Cloud Zero のプロビジョニング', requiresTenant: false };

export async function run(ctx: StepContext) {
  // Zero インスタンスを作成して .env を書き、テナント DB (tenant_acme, tenant_globex) を作る。
  // 既に DATABASE_URL があれば作成はスキップされる。
  const result = await provision(ctx.log);

  // 接続先が変わった可能性があるので、キャッシュ済みのプールを全て破棄する
  await ctx.dbs.reset();
  return result;
}
