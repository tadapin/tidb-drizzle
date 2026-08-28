import { count, desc, eq, inArray, sql } from 'drizzle-orm';
import { comments, posts, users } from '../db/schema';
import type { StepContext } from './types';

export const meta = { id: '04-query', title: 'クエリ（リレーション・条件・集計）' };

export async function run({ db, log }: StepContext) {
  // (1) Relational Queries の with によるネスト取得。Drizzle 1.0 は LEFT JOIN LATERAL を生成するため、
  //     LATERAL 非対応の TiDB では構文エラーになる。ここでは失敗をそのまま記録する
  let withError: string | null = null;
  try {
    await db.query.users.findMany({ with: { posts: { with: { comments: true } } }, limit: 1 });
  } catch (e) {
    withError = ((e as { cause?: Error }).cause ?? (e as Error)).message;
    log(`with によるネスト取得は TiDB では失敗: ${withError.slice(0, 60)}...`);
  }

  // (2) 代替 A: 親 → 子 → 孫を 3 回のクエリで取り、アプリ側で組み立てる（型はすべてスキーマ由来）
  const recentUsers = await db.select().from(users).orderBy(desc(users.id)).limit(3);
  const userIds = recentUsers.map((u) => u.id);
  const postRows = userIds.length ? await db.select().from(posts).where(inArray(posts.userId, userIds)).orderBy(desc(posts.createdAt)) : [];
  const postIds = postRows.map((p) => p.id);
  const commentRows = postIds.length ? await db.select().from(comments).where(inArray(comments.postId, postIds)) : [];
  const usersWithPosts = recentUsers.map((u) => ({
    ...u,
    posts: postRows.filter((p) => p.userId === u.id).map((p) => ({ ...p, comments: commentRows.filter((c) => c.postId === p.id) })),
  }));
  log(`直近 ${usersWithPosts.length} ユーザーと投稿・コメントを 3 クエリで取得`);

  // (3) 代替 B: 相関サブクエリ + json_arrayagg で 1 クエリにまとめる（TiDB で動く。型は sql<T> で与える）
  const usersWithPostsJson = await db
    .select({
      id: users.id,
      name: users.name,
      posts: sql<{ id: string; title: string }[]>`(
        SELECT COALESCE(JSON_ARRAYAGG(JSON_OBJECT('id', CAST(p.id AS CHAR), 'title', p.title)), JSON_ARRAY())
          FROM posts p WHERE p.user_id = ${users.id}
      )`,
    })
    .from(users)
    .orderBy(desc(users.id))
    .limit(3);

  // 生成列 plan での絞り込み。with を使わない findMany は TiDB でも動く。plan は型付きの通常カラム
  const proUsers = await db.query.users.findMany({ where: { plan: 'pro' }, columns: { id: true, name: true, plan: true } });
  log(`plan='pro' のユーザー: ${proUsers.length} 件`);

  // ページング: 並び順を固定して limit で絞る
  const page = await db
    .select({ id: posts.id, title: posts.title, createdAt: posts.createdAt })
    .from(posts)
    .where(eq(posts.published, true))
    .orderBy(desc(posts.createdAt), desc(posts.id))
    .limit(2);

  // 集計: ユーザーごとの投稿数と全体の件数
  const postsPerUser = await db.select({ userId: posts.userId, count: count() }).from(posts).groupBy(posts.userId);
  const totals = { users: await db.$count(users), posts: await db.$count(posts), comments: await db.$count(comments) };
  log(`件数: ${JSON.stringify(totals)}`);

  return { withError, usersWithPosts, usersWithPostsJson, proUsers, page, postsPerUser, totals };
}
