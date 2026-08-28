import { IsEmail, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

/** POST /api/users のリクエストボディ。ValidationPipe が検証する */
export class CreateUserDto {
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsEmail()
  @MaxLength(255)
  email!: string;

  /** テナント固有の可変属性。users.attributes (JSON) に入る。plan を含めると生成列 plan に反映される */
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;
}
