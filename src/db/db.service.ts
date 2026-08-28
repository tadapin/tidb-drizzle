import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { tenantDatabase } from '../env';
import { createDb, type Db } from './client';

/**
 * テナント別データベースの Drizzle インスタンスを管理する。
 * テナントごとに 1 プール（mysql2）+ 1 Drizzle を初回アクセス時に作り、以降は再利用する。
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly clients = new Map<string, ReturnType<typeof createDb>>();

  /** テナントの DB に接続する Drizzle インスタンスを返す */
  forTenant(tenant: string): Db {
    const database = tenantDatabase(tenant);
    let client = this.clients.get(database);
    if (!client) {
      client = createDb(database);
      this.clients.set(database, client);
    }
    return client.db;
  }

  /** 生成済みプールの DB 名一覧（プール状態の表示用） */
  get openDatabases(): string[] {
    return [...this.clients.keys()];
  }

  /** 全プールを閉じて破棄する（provision で接続先が変わったときにも使う） */
  async reset(): Promise<void> {
    await Promise.all([...this.clients.values()].map((c) => c.pool.promise().end()));
    this.clients.clear();
  }

  async onModuleDestroy() {
    await this.reset();
  }
}
