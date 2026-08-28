import { Transform } from 'class-transformer';
import { IsBoolean, IsNumberString, IsOptional, IsString, MaxLength } from 'class-validator';

/** POST /api/posts のリクエストボディ */
export class CreatePostDto {
  /** BIGINT の id は JSON では文字列で受け渡す */
  @IsNumberString()
  userId!: string;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  body!: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

/** POST /api/posts/:id/comments のリクエストボディ */
export class CreateCommentDto {
  @IsNumberString()
  userId!: string;

  @IsString()
  body!: string;
}

/** GET /api/posts のクエリ。?published=true&take=20&cursor=<id> */
export class ListPostsQuery {
  @IsOptional()
  @Transform(({ value }) => value === 'true')
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  take?: number;

  @IsOptional()
  @IsNumberString()
  cursor?: string;
}
