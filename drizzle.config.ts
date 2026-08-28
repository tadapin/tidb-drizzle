import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit の設定。`drizzle-kit generate`（SQL 生成）はスキーマとスナップショットだけを見るので DB 接続は不要。
// `drizzle-kit studio` など DB に繋ぐコマンドのために、.env があれば接続先も渡す（開発用テナント）。
if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'mysql',
  schema: './src/db/schema.ts',
  out: './migrations',
  ...(url ? { dbCredentials: { url } } : {}),
});
