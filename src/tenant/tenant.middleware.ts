import { BadRequestException, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { tenants } from '../env';
import { runWithTenant } from './tenant.context';

/** `x-tenant-id` ヘッダを読み、以降の処理を該当テナントのコンテキストで実行する */
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    const tenant = req.header('x-tenant-id');
    if (!tenant) return next(); // テナント不要なステップ (00-provision) のために通す
    if (!tenants().includes(tenant)) {
      throw new BadRequestException(`未知のテナントです: ${tenant}（TENANTS=${tenants().join(',')}）`);
    }
    runWithTenant(tenant, () => next());
  }
}
