import { comments, events, posts, users } from '../db/schema';
import type { StepContext } from './types';

export const meta = { id: '11-reset', title: 'データのリセット（選択中テナント）' };

export async function run({ db, tenant, log }: StepContext) {
  // 依存順に消す。users を消せば posts/comments は CASCADE で消えるが、明示的に書いておく
  const deleted = await db.transaction(async (tx) => {
    const [c] = await tx.delete(comments);
    const [p] = await tx.delete(posts);
    const [u] = await tx.delete(users);
    const [e] = await tx.delete(events);
    return { comments: c.affectedRows, posts: p.affectedRows, users: u.affectedRows, events: e.affectedRows };
  });
  log(`${tenant}: comments=${deleted.comments} posts=${deleted.posts} users=${deleted.users} events=${deleted.events} を削除`);
  return { tenant, deleted };
}
