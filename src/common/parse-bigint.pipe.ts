import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/** パスパラメータの id（文字列）を BigInt に変換する */
@Injectable()
export class ParseBigIntPipe implements PipeTransform<string, bigint> {
  transform(value: string): bigint {
    if (!/^\d+$/.test(value)) throw new BadRequestException(`id は数値の文字列で指定してください: ${value}`);
    return BigInt(value);
  }
}
