import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/mysql2';
import { createPool, type Pool } from 'mysql2';
import { parseDatabaseUrl } from '../env';
import { relations } from './schema';

/** テナントごとのプール上限。07-pooling でこの値以下の接続しか使われないことを確認する */
export const POOL_CONNECTION_LIMIT = 5;

/**
 * 指定データベースに接続する mysql2 のプールと Drizzle インスタンスを作る。
 * Drizzle 自体は接続を持たず、mysql2 のプールをそのまま使う。TLS とプール設定は mysql2 側で行う。
 * プールはコールバック版 `mysql2` の createPool で作る。Drizzle 1.0 rc の mysql2 ドライバは
 * client.config を参照するため、`mysql2/promise` のプールを渡すと起動時に落ちる。
 */
export function createDb(database: string) {
  const conn = parseDatabaseUrl();
  const pool: Pool = createPool({
    host: conn.host,
    port: conn.port,
    user: conn.user,
    password: conn.password,
    database,
    connectionLimit: POOL_CONNECTION_LIMIT,
    // ミリ秒。TiDB Cloud 側の idle 切断より短くしておく
    idleTimeout: 300_000,
    // TiDB Cloud 公開エンドポイントは公的 CA の証明書なので CA ファイルは不要。検証は必ず有効にする
    ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    // BIGINT を精度を落とさず受け取る。2^53 を超える値（AUTO_RANDOM の id など）は文字列で返り、
    // スキーマで bigint モードにした列は Drizzle が BigInt に変換する。
    // Drizzle 1.0 rc は drizzle() の中で pool.config.supportBigNumbers を立てるが、mysql2 のプールは接続設定を
    // 別オブジェクト (connectionConfig) に持つため効かない。createPool に明示しないと id が丸められる
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
  const db = drizzle({ client: pool, relations });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>['db'];

/**
 * 生 SQL の SELECT 結果を行配列として受け取る。
 * Drizzle (mysql2) の db.execute() は mysql2 の [rows, fields] をそのまま返すが、型が ResultSetHeader 固定で
 * SELECT の行型を指定できないため、ここで型を付ける。
 */
export async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  const [result] = await db.execute(query);
  return result as unknown as T[];
}
