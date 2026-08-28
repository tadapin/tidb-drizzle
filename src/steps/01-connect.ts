import { sql } from 'drizzle-orm';
import { rows } from '../db/client';
import type { StepContext } from './types';

export const meta = { id: '01-connect', title: '接続と TLS の確認' };

export async function run({ db, log }: StepContext) {
  // Drizzle は mysql2 のプールをそのまま使う。初回のクエリでプールから接続が張られる。
  // db.execute() は mysql2 の [rows, fields] をそのまま返す
  const [info] = await rows<{ version: string; database: string; user: string }>(db, sql`
    SELECT VERSION() AS version, DATABASE() AS \`database\`, CURRENT_USER() AS user
  `);
  log(`TiDB バージョン: ${info.version}`);
  log(`接続中のデータベース: ${info.database}`);

  // TLS が有効なら Ssl_cipher に暗号スイート名が入る。空なら平文接続
  const [ssl] = await rows<{ Variable_name: string; Value: string }>(db, sql`SHOW STATUS LIKE 'Ssl_cipher'`);
  log(`TLS 暗号スイート: ${ssl.Value || '(TLS 無効)'}`);

  return { ...info, sslCipher: ssl.Value, tlsEnabled: ssl.Value !== '' };
}
