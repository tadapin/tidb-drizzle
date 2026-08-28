import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** プロジェクト直下の .env。`npm run provision` が生成する */
export const ENV_PATH = resolve(process.cwd(), '.env');

/** .env があれば process.env に読み込む（Node 22 標準の loadEnvFile を使用） */
export function loadEnv(): void {
  if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);
}

export interface ConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

/** DATABASE_URL (mysql://user:pass@host:4000/db?...) を分解する */
export function parseDatabaseUrl(url = process.env.DATABASE_URL): ConnectionConfig {
  if (!url) throw new Error('DATABASE_URL が未設定です。`npm run provision` を実行してください');
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 4000),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, '') || 'test',
  };
}

export function isProvisioned(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/** TENANTS=acme,globex → ['acme', 'globex'] */
export function tenants(): string[] {
  return (process.env.TENANTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** テナント名 → データベース名 */
export function tenantDatabase(tenant: string): string {
  if (!/^[a-z0-9_]+$/.test(tenant)) throw new Error(`不正なテナント名です: ${tenant}`);
  return `tenant_${tenant}`;
}

/** Prisma CLI (migrate deploy) に渡す、テナント DB を指した DATABASE_URL */
export function tenantDatabaseUrl(tenant: string): string {
  const u = new URL(process.env.DATABASE_URL ?? '');
  u.pathname = `/${tenantDatabase(tenant)}`;
  return u.toString();
}

/** TiDB Cloud Zero の付帯情報（UI 表示用） */
export function zeroInfo() {
  return {
    claimUrl: process.env.TIDB_CLAIM_URL,
    expiresAt: process.env.TIDB_EXPIRES_AT,
  };
}
