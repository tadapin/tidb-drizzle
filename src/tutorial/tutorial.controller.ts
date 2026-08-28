import { Controller, Get, Header, Param, Post } from '@nestjs/common';
import { TutorialService } from './tutorial.service';

@Controller()
export class TutorialController {
  constructor(private readonly tutorial: TutorialService) {}

  /** チュートリアル本体（TUTORIAL.md を描画） */
  @Get()
  @Header('content-type', 'text/html; charset=utf-8')
  index(): string {
    return this.tutorial.renderPage();
  }

  /** プロビジョニング状態・テナント一覧・ステップ一覧 */
  @Get('api/status')
  status() {
    return this.tutorial.status();
  }

  /** ステップを実行する。テナントは x-tenant-id ヘッダ（TenantMiddleware が解釈） */
  @Post('api/steps/:id')
  run(@Param('id') id: string) {
    return this.tutorial.runStep(id);
  }
}
