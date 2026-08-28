import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { BigIntInterceptor } from './common/bigint.interceptor';
import { DbModule } from './db/db.module';
import { PostsModule } from './posts/posts.module';
import { TenantMiddleware } from './tenant/tenant.middleware';
import { TutorialController } from './tutorial/tutorial.controller';
import { TutorialService } from './tutorial/tutorial.service';
import { UsersModule } from './users/users.module';

@Module({
  imports: [DbModule, UsersModule, PostsModule],
  controllers: [TutorialController],
  providers: [TutorialService, { provide: APP_INTERCEPTOR, useClass: BigIntInterceptor }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // テナント DB を触る API にテナントコンテキストを付与する（api/status は対象外）
    consumer.apply(TenantMiddleware).forRoutes('api/steps', 'api/users', 'api/posts');
  }
}
