import { autoRandomId, events, posts, users } from '../db/schema';
import type { StepContext } from './types';

export const meta = { id: '06-transaction', title: 'トランザクション（コミットとロールバック）' };

export async function run({ db, log }: StepContext) {
  const suffix = Date.now().toString(36);

  // db.transaction のコールバックが例外を投げるとロールバックされる（tx.rollback() でも可）
  let rolledBack = false;
  try {
    await db.transaction(async (tx) => {
      const [{ id }] = await tx.insert(users).values({ name: '途中で失敗', email: `rollback-${suffix}@example.com` }).$returningId();
      await tx.insert(posts).values({ userId: id, title: 'この投稿は残らない', body: '' });
      throw new Error('意図的に失敗させてロールバックする');
    });
  } catch (e) {
    rolledBack = true;
    log(`ロールバック: ${(e as Error).message}`);
  }
  const ghost = await db.query.users.findFirst({ where: { email: `rollback-${suffix}@example.com` } });
  log(`ロールバック後のユーザー: ${ghost ? '残っている（異常）' : '存在しない（正常）'}`);

  // 正常系: 複数テーブルへの書き込みを 1 トランザクションでコミットする
  const committed = await db.transaction(async (tx) => {
    const [{ id: userId }] = await tx
      .insert(users)
      .values({ name: `佐藤 ${suffix}`, email: `sato-${suffix}@example.com`, attributes: { plan: 'free' } })
      .$returningId();
    const [{ id: postId }] = await tx.insert(posts).values({ userId, title: 'トランザクション内の投稿', body: '', published: true }).$returningId();
    await tx.insert(events).values({ id: autoRandomId(), userId, type: 'post.created', payload: { postId: postId.toString() } });
    return { userId, postId };
  });
  log(`コミット: user=${committed.userId} post=${committed.postId}`);

  return { rolledBack, ghostExists: ghost !== undefined, committed };
}
