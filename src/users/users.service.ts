import { Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq, getTableColumns } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { posts, users } from '../db/schema';
import { currentTenant } from '../tenant/tenant.context';
import { CreateUserDto } from './users.dto';

/** 一覧の 1 行。select の内容から型が導出される */
export type UserSummary = Awaited<ReturnType<UsersService['findAll']>>[number];

@Injectable()
export class UsersService {
  constructor(private readonly dbs: DbService) {}

  /** 現在のテナントの Drizzle インスタンス。リクエストごとにテナントが変わるので毎回引く */
  private get db() {
    return this.dbs.forTenant(currentTenant());
  }

  /** 投稿数付きの一覧。db.$count() は相関サブクエリとして select に埋め込める */
  findAll() {
    const db = this.db;
    return db
      .select({ ...getTableColumns(users), postCount: db.$count(posts, eq(posts.userId, users.id)) })
      .from(users)
      .orderBy(desc(users.id));
  }

  /** 詳細: ユーザー + 投稿一覧。ネスト取得（with）は TiDB で使えないので 2 クエリで組む */
  async findOne(id: bigint) {
    const user = await this.db.query.users.findFirst({ where: { id } });
    if (!user) throw new NotFoundException(`user ${id} が見つかりません`);
    const userPosts = await this.db.select().from(posts).where(eq(posts.userId, id)).orderBy(desc(posts.createdAt));
    return { ...user, posts: userPosts };
  }

  /** MySQL には RETURNING が無いので、$returningId() で採番値を受け取ってから読み直す */
  async create(dto: CreateUserDto) {
    const [{ id }] = await this.db.insert(users).values(dto).$returningId();
    return this.db.query.users.findFirst({ where: { id } });
  }
}
