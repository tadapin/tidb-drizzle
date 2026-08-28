import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, getTableColumns, lt } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { comments, posts, users } from '../db/schema';
import { currentTenant } from '../tenant/tenant.context';
import { CreateCommentDto, CreatePostDto, ListPostsQuery } from './posts.dto';

/** 一覧・詳細の型は、クエリの戻り値から導出する（Prisma の GetPayload に相当） */
export type PostListItem = Awaited<ReturnType<PostsService['findAll']>>[number];
export type PostDetail = Awaited<ReturnType<PostsService['findOne']>>;

@Injectable()
export class PostsService {
  constructor(private readonly dbs: DbService) {}

  private get db() {
    return this.dbs.forTenant(currentTenant());
  }

  /** 一覧: 投稿 + 著者 + コメント数。select ビルダーで JOIN と相関サブクエリを組む */
  findAll(query: ListPostsQuery) {
    const db = this.db;
    const take = Math.min(query.take ?? 20, 100);
    return db
      .select({
        id: posts.id,
        title: posts.title,
        published: posts.published,
        createdAt: posts.createdAt,
        user: { id: users.id, name: users.name },
        commentCount: db.$count(comments, eq(comments.postId, posts.id)),
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .where(
        and(
          query.published === undefined ? undefined : eq(posts.published, query.published),
          // keyset ページング。id の降順で、cursor より小さい id から次ページを返す
          query.cursor ? lt(posts.id, BigInt(query.cursor)) : undefined,
        ),
      )
      .orderBy(desc(posts.id))
      .limit(take);
  }

  /**
   * 詳細: 投稿 + 著者 + コメント（コメントの著者付き）。
   * Relational Queries の with は LEFT JOIN LATERAL を生成し TiDB では使えないため、JOIN と 2 クエリで組む
   */
  async findOne(id: bigint) {
    const db = this.db;
    const [post] = await db
      .select({ ...getTableColumns(posts), user: { id: users.id, name: users.name } })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.userId))
      .where(eq(posts.id, id));
    if (!post) throw new NotFoundException(`post ${id} が見つかりません`);
    const postComments = await db
      .select({ ...getTableColumns(comments), user: { id: users.id, name: users.name } })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.userId))
      .where(eq(comments.postId, id))
      .orderBy(asc(comments.createdAt));
    return { ...post, comments: postComments };
  }

  async create(dto: CreatePostDto) {
    const [{ id }] = await this.db
      .insert(posts)
      .values({ userId: BigInt(dto.userId), title: dto.title, body: dto.body, published: dto.published ?? false })
      .$returningId();
    return this.findOne(id);
  }

  async addComment(postId: bigint, dto: CreateCommentDto) {
    await this.findOne(postId); // 存在確認（無ければ 404）
    const [{ id }] = await this.db.insert(comments).values({ postId, userId: BigInt(dto.userId), body: dto.body }).$returningId();
    return this.db.query.comments.findFirst({ where: { id } });
  }

  async remove(id: bigint): Promise<void> {
    await this.findOne(id);
    await this.db.delete(posts).where(eq(posts.id, id)); // comments は FK の CASCADE で消える
  }
}
