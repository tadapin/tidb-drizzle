import type { Db } from '../db/client';
import type { DbService } from '../db/db.service';

export interface StepContext {
  /** 選択中テナントの Drizzle インスタンス */
  db: Db;
  /** 他テナントにアクセスしたいとき用 */
  dbs: DbService;
  tenant: string;
  log: (line: string) => void;
}

export interface StepMeta {
  id: string;
  title: string;
  /** false のステップはテナント未選択でも実行できる（00-provision） */
  requiresTenant?: boolean;
}

export interface StepModule {
  meta: StepMeta;
  run: (ctx: StepContext) => Promise<unknown>;
}
