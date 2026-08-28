import { AsyncLocalStorage } from 'node:async_hooks';
import { BadRequestException } from '@nestjs/common';

interface TenantStore {
  tenant: string;
}

/**
 * リクエスト単位のテナントコンテキスト。
 * NestJS の request-scoped provider を使う方法もあるが、DI ツリー全体が request scope に
 * 引きずられるため、AsyncLocalStorage で持ち回るほうが軽い。
 */
const storage = new AsyncLocalStorage<TenantStore>();

export function runWithTenant<T>(tenant: string, fn: () => T): T {
  return storage.run({ tenant }, fn);
}

/** 現在のテナント。未設定なら 400 */
export function currentTenant(): string {
  const store = storage.getStore();
  if (!store) throw new BadRequestException('x-tenant-id ヘッダでテナントを指定してください');
  return store.tenant;
}

export function currentTenantOrNull(): string | null {
  return storage.getStore()?.tenant ?? null;
}
