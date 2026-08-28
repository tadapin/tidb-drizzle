import { writeFileSync } from 'node:fs';
import { createConnection } from 'mysql2/promise';
import { ENV_PATH, isProvisioned, loadEnv, parseDatabaseUrl, tenantDatabase, tenants, zeroInfo } from './env';

const ZERO_API = 'https://zero.tidbapi.com/v1beta1/instances';
const DEFAULT_TENANTS = ['acme', 'globex'];

export interface ProvisionResult {
  created: boolean;
  host: string;
  tenants: string[];
  expiresAt?: string;
  claimUrl?: string;
}

interface ZeroResponse {
  instance: {
    id: string;
    connection: { host: string; port: number; username: string; password: string };
    connectionString: string;
    claimInfo?: { claimUrl?: string };
    expiresAt?: string;
  };
}

/**
 * TiDB Cloud Zero を作成して .env を書き、テナント DB を作る。
 * 既に DATABASE_URL があれば作成はスキップし、テナント DB の作成 (IF NOT EXISTS) だけ行う。
 */
export async function provision(log: (line: string) => void = console.log): Promise<ProvisionResult> {
  loadEnv();
  let created = false;

  if (!isProvisioned()) {
    log('TiDB Cloud Zero インスタンスを作成しています...');
    const res = await fetch(ZERO_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tag: 'tidb-typescript-drizzle' }),
    });
    if (!res.ok) throw new Error(`Zero API エラー: ${res.status} ${await res.text()}`);
    const { instance } = (await res.json()) as ZeroResponse;
    const c = instance.connection;
    // 開発用テナント (先頭) の DB を指す
    const devDb = tenantDatabase(DEFAULT_TENANTS[0]);
    const url = `mysql://${encodeURIComponent(c.username)}:${encodeURIComponent(c.password)}@${c.host}:${c.port}/${devDb}`;
    const lines = [
      `# TiDB Cloud Zero (${new Date().toISOString()} に生成)。30 日で失効。永続化する場合は TIDB_CLAIM_URL を開いて claim する`,
      `DATABASE_URL="${url}"`,
      `TENANTS=${DEFAULT_TENANTS.join(',')}`,
      `TIDB_EXPIRES_AT=${instance.expiresAt ?? ''}`,
      `TIDB_CLAIM_URL=${instance.claimInfo?.claimUrl ?? ''}`,
      '',
    ];
    writeFileSync(ENV_PATH, lines.join('\n'), { mode: 0o600 });
    loadEnv();
    created = true;
    log(`作成しました: host=${c.host} expiresAt=${instance.expiresAt}`);
    log(`.env を書きました: ${ENV_PATH}`);
  } else {
    log('DATABASE_URL が設定済みのためインスタンス作成はスキップします');
  }

  // テナント DB の作成。DDL は mysql2 の接続で直接実行する（database を指定しない）
  const { database: _ignored, ...conn } = parseDatabaseUrl();
  const connection = await createConnection({ ...conn, ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } });
  try {
    for (const t of tenants()) {
      const db = tenantDatabase(t);
      await connection.query(`CREATE DATABASE IF NOT EXISTS \`${db}\``);
      log(`テナント DB を確認しました: ${db}`);
    }
  } finally {
    await connection.end();
  }

  const { host } = new URL(process.env.DATABASE_URL!);
  return { created, host, tenants: tenants(), ...zeroInfo() };
}

if (require.main === module) {
  provision()
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e: Error) => {
      console.error(e.message);
      process.exit(1);
    });
}
