import type { StepModule } from './types';
import * as s00 from './00-provision';
import * as s01 from './01-connect';
import * as s02 from './02-migrate';
import * as s03 from './03-insert';
import * as s04 from './04-query';
import * as s05 from './05-update-delete';
import * as s06 from './06-transaction';
import * as s07 from './07-pooling';
import * as s08 from './08-raw-sql';
import * as s09 from './09-tidb-features';
import * as s10 from './10-tenant-isolation';
import * as s11 from './11-reset';
import * as s12 from './12-rest-api';

/** ステップ一覧。ファイル名は meta.id と一致させる（TUTORIAL.md の <!-- run: id --> がソースを読む） */
export const steps: StepModule[] = [s00, s01, s02, s03, s04, s05, s06, s07, s08, s09, s10, s11, s12];

export function findStep(id: string): StepModule | undefined {
  return steps.find((s) => s.meta.id === id);
}

export type { StepContext, StepModule } from './types';
