import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, Observable } from 'rxjs';

/**
 * Prisma の BigInt（BIGINT 列）は JSON.stringify できないため、レスポンス全体を走査して文字列にする。
 * API の id はすべて文字列として扱う（JavaScript の number は 2^53 までしか安全に表せない）。
 */
@Injectable()
export class BigIntInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data) => (data === undefined ? data : JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))))),
    );
  }
}
