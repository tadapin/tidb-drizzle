import { eq } from 'drizzle-orm';
import { comments, posts, users } from '../db/schema';
import type { StepContext } from './types';

export const meta = { id: '05-update-delete', title: '更新と削除（外部キーの CASCADE）' };

export async function run({ db, log }: StepContext) {
  const user = await db.query.users.findFirst({ orderBy: { id: 'desc' } });
  if (!user) throw new Error('ユーザーがいません。先に 03-insert を実行してください');

  // 更新: JSON 列を書き換えると生成列 plan も追従する。update は戻り値を返さないので読み直す
  await db.update(users).set({ attributes: { plan: 'enterprise', locale: 'ja' } }).where(eq(users.id, user.id));
  const updated = await db.query.users.findFirst({ where: { id: user.id } });
  log(`attributes を更新 → 生成列 plan=${updated?.plan}`);

  // 条件付きの一括更新。結果は mysql2 の ResultSetHeader（affectedRows）
  const [unpublished] = await db.update(posts).set({ published: false }).where(eq(posts.userId, user.id));
  log(`投稿 ${unpublished.affectedRows} 件を非公開に更新`);

  // 削除: 親 (users) を消すと、FK の ON DELETE CASCADE で posts と comments も TiDB 側で消える
  const before = {
    posts: await db.$count(posts, eq(posts.userId, user.id)),
    comments: await db.$count(comments, eq(comments.userId, user.id)),
  };
  await db.delete(users).where(eq(users.id, user.id));
  const after = {
    posts: await db.$count(posts, eq(posts.userId, user.id)),
    comments: await db.$count(comments, eq(comments.userId, user.id)),
  };
  log(`users.id=${user.id} を削除: posts ${before.posts}→${after.posts}, comments ${before.comments}→${after.comments}`);

  return { deletedUserId: user.id, before, after };
}
