import type { StepContext } from './types';

export const meta = { id: '12-rest-api', title: 'REST API（NestJS のリソース構成）' };

/** このサーバ自身の REST API を呼び、リクエストとレスポンスを記録する */
export async function run({ tenant, log }: StepContext) {
  const base = `http://localhost:${process.env.PORT ?? 3000}`;
  const calls: { request: string; status: number; body: unknown }[] = [];
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-tenant-id': tenant },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = res.status === 204 ? null : await res.json();
    log(`${method} ${path} → ${res.status}`);
    calls.push({ request: `${method} ${path}`, status: res.status, body: json });
    return json;
  };

  const suffix = Date.now().toString(36);
  // 親: ユーザー作成。attributes.plan は生成列 plan に反映される
  const user = await call('POST', '/api/users', { name: `API ${suffix}`, email: `api-${suffix}@example.com`, attributes: { plan: 'pro' } });
  // 子: 投稿作成。BIGINT の id は文字列で受け渡す
  const post = await call('POST', '/api/posts', { userId: user.id, title: `REST 経由の投稿 ${suffix}`, body: '本文', published: true });
  // 孫: コメント追加
  await call('POST', `/api/posts/${post.id}/comments`, { userId: user.id, body: 'API からのコメント' });
  // 一覧（著者とコメント数付き）と詳細（コメント一覧付き）
  await call('GET', '/api/posts?published=true&take=3');
  await call('GET', `/api/posts/${post.id}`);
  // バリデーション: title を欠くと ValidationPipe が 400 を返す
  await call('POST', '/api/posts', { userId: user.id, body: '本文だけ' });
  // 削除。comments は FK の CASCADE で消える
  await call('DELETE', `/api/posts/${post.id}`);
  await call('GET', `/api/posts/${post.id}`);

  return { tenant, calls };
}
