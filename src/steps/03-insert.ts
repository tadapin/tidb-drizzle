import { asc, eq } from 'drizzle-orm';
import { autoRandomId, comments, events, posts, users } from '../db/schema';
import type { StepContext } from './types';

export const meta = { id: '03-insert', title: 'データの登録（親子をトランザクションで、ログは一括で）' };

export async function run({ db, log }: StepContext) {
  const suffix = Date.now().toString(36);

  // 親: users。MySQL には RETURNING が無いため、$returningId() で採番値だけ受け取り、必要なら読み直す
  const [{ id: userId }] = await db
    .insert(users)
    .values({ name: `山田 ${suffix}`, email: `yamada-${suffix}@example.com`, attributes: { plan: 'pro', locale: 'ja' } })
    .$returningId();
  const user = await db.query.users.findFirst({ where: { id: userId } });
  log(`users.id=${userId} (AUTO_INCREMENT) plan=${user?.plan} ← 生成列`);

  // 子と孫: Drizzle にはネストした create が無いので、トランザクションの中で順に insert する
  const postId = await db.transaction(async (tx) => {
    const [{ id }] = await tx
      .insert(posts)
      .values({ userId, title: `TiDB と Drizzle ${suffix}`, body: 'トランザクション内で登録した投稿です', published: true })
      .$returningId();
    await tx.insert(comments).values([
      { postId: id, userId, body: '最初のコメント' },
      { postId: id, userId, body: '2 つ目のコメント' },
    ]);
    return id;
  });
  // 読み戻しも 2 クエリ（Relational Queries の with は TiDB で使えない。04-query を参照）
  const [post] = await db.select().from(posts).where(eq(posts.id, postId));
  const postComments = await db.select().from(comments).where(eq(comments.postId, postId)).orderBy(asc(comments.id));
  log(`posts.id=${postId} comments=${postComments.map((c) => c.id).join(', ')}`);

  // 一括登録: 配列を values に渡すと 1 本の INSERT ... VALUES (...), (...) になる。
  // events の主キーは AUTO_RANDOM。Drizzle が渡す DEFAULT を TiDB が受け付けないため、id に NULL を明示する
  const [inserted] = await db.insert(events).values([
    { id: autoRandomId(), userId, type: 'login', payload: { ip: '203.0.113.10' } },
    { id: autoRandomId(), userId, type: 'view', payload: { postId: postId.toString() } },
  ]);
  log(`events: ${inserted.affectedRows} 件登録（AUTO_RANDOM 主キー / TTL で 7 日後に自動削除）`);

  return { user, post: { ...post, comments: postComments } };
}
