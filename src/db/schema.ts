import { defineRelations, sql } from 'drizzle-orm';
import { bigint, boolean, datetime, index, json, mysqlTable, text, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';

// テーブル定義。ここから drizzle-kit がマイグレーション SQL を、drizzle-orm が型を導出する。
// BIGINT は bigint モード（AUTO_RANDOM の値は 2^53 を超えるため number では表せない）。
const createdAt = () => datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`);

/** 親: ユーザー。主キーは AUTO_INCREMENT */
export const users = mysqlTable(
  'users',
  {
    id: bigint('id', { mode: 'bigint' }).autoincrement().primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    /** テナント固有の可変属性。JSON 型 */
    attributes: json('attributes').$type<Record<string, unknown>>(),
    /** TiDB の仮想生成列。attributes->>'$.plan' から導出される。Drizzle は生成列を DSL で表現できる */
    plan: varchar('plan', { length: 20 }).generatedAlwaysAs(sql`\`attributes\`->>'$.plan'`, { mode: 'virtual' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_key').on(t.email), index('idx_users_plan').on(t.plan)],
);

/** 子: 投稿 */
export const posts = mysqlTable(
  'posts',
  {
    id: bigint('id', { mode: 'bigint' }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'bigint' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body').notNull(),
    published: boolean('published').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('posts_user_id_idx').on(t.userId)],
);

/** 孫: コメント */
export const comments = mysqlTable(
  'comments',
  {
    id: bigint('id', { mode: 'bigint' }).autoincrement().primaryKey(),
    postId: bigint('post_id', { mode: 'bigint' })
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'bigint' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('comments_post_id_idx').on(t.postId), index('comments_user_id_idx').on(t.userId)],
);

/**
 * イベントログ（追記専用）。TiDB 固有機能を 2 つ使う。いずれもマイグレーション SQL で手編集している。
 * - 主キーは AUTO_RANDOM。Drizzle の DSL には無いので autoincrement() と宣言し、SQL を AUTO_RANDOM に書き換える。
 *   drizzle-kit はスナップショット同士を比較するため、手編集した SQL は次回の generate に影響しない
 * - TTL: created_at + 7 日で自動削除。TTL テーブルは外部キーの親になれないためリレーションは張らない
 */
export const events = mysqlTable(
  'events',
  {
    id: bigint('id', { mode: 'bigint' }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'bigint' }).notNull(),
    type: varchar('type', { length: 50 }).notNull(),
    payload: json('payload').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index('events_user_id_idx').on(t.userId)],
);

export const schema = { users, posts, comments, events };

/**
 * AUTO_RANDOM 列への insert で id に渡す値。
 * Drizzle は values() で省略した列に DEFAULT キーワードを渡すが、TiDB の AUTO_RANDOM 列は DEFAULT を受け付けない
 * （"Field 'id' doesn't have a default value"）。NULL を渡すと採番される。
 */
export const autoRandomId = () => sql`NULL`;

/**
 * Relational Queries v2 の関係定義。db.query.users.findMany({ with: { posts: ... } }) の型を与える。
 * ただし with（ネスト取得）が生成する SQL は LEFT JOIN LATERAL を使い、TiDB（v8.5 時点）では構文エラーになる。
 * 04-query で実際に失敗させて確認している。ネスト取得は select ビルダーで組む（posts.service.ts を参照）
 */
export const relations = defineRelations(schema, (r) => ({
  users: {
    posts: r.many.posts(),
    comments: r.many.comments(),
  },
  posts: {
    user: r.one.users({ from: r.posts.userId, to: r.users.id }),
    comments: r.many.comments(),
  },
  comments: {
    post: r.one.posts({ from: r.comments.postId, to: r.posts.id }),
    user: r.one.users({ from: r.comments.userId, to: r.users.id }),
  },
}));
