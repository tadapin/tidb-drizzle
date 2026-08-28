import { Injectable, NotFoundException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import hljs from 'highlight.js';
import { marked } from 'marked';
import { DbService } from '../db/db.service';
import { isProvisioned, tenants, zeroInfo } from '../env';
import { findStep, steps } from '../steps';
import { currentTenant, currentTenantOrNull } from '../tenant/tenant.context';

export interface StepResult {
  ok: boolean;
  step: string;
  tenant: string | null;
  logs: string[];
  result?: unknown;
  error?: string;
  durationMs: number;
}

@Injectable()
export class TutorialService {
  constructor(private readonly db: DbService) {}

  status() {
    return { provisioned: isProvisioned(), tenants: tenants(), ...zeroInfo(), steps: steps.map((s) => s.meta) };
  }

  /**
   * TUTORIAL.md を HTML にする。
   * - <!-- run: <step-id> -->  → src/steps/<id>.ts のソース表示 + 実行ボタン
   * - <!-- file: <path> -->    → プロジェクト内ファイルのソース表示（実行ボタン無し）
   * ソースコードを marked に通すと空行以降が Markdown として解釈されて崩れるため、
   * いったんプレースホルダにして Markdown を変換してから HTML を差し込む。
   */
  renderPage(): string {
    const blocks = new Map<string, string>();
    const placeholder = (html: string) => {
      const key = `@@BLOCK${blocks.size}@@`;
      blocks.set(key, html);
      return key;
    };
    const md = readFileSync(resolve(process.cwd(), 'TUTORIAL.md'), 'utf8')
      .replace(/<!--\s*run:\s*([\w-]+)\s*-->/g, (_m, id: string) => placeholder(this.renderStep(id)))
      .replace(/<!--\s*file:\s*([\w./-]+)\s*-->/g, (_m, path: string) => placeholder(this.renderFile(path)));
    toc.length = 0; // heading レンダラが見出しを積む
    const body = marked
      .parse(md, { async: false })
      .replace(/<p>(@@BLOCK\d+@@)<\/p>/g, (_m, key: string) => blocks.get(key) ?? '');
    const nav = toc.map((h) => `<a class="toc-${h.depth}" href="#${h.id}">${h.text}</a>`).join('\n');
    return LAYOUT.replace('{{toc}}', nav).replace('{{body}}', body);
  }

  private renderStep(id: string): string {
    const step = findStep(id);
    if (!step) throw new Error(`TUTORIAL.md が未知のステップを参照しています: ${id}`);
    // 表示するのは実行されるファイルそのもの（src/steps/<id>.ts）
    const source = readFileSync(resolve(process.cwd(), 'src/steps', `${id}.ts`), 'utf8');
    return `
<section class="step" id="${id}" data-step="${id}">
<div class="step-head"><code>src/steps/${id}.ts</code>
<button class="run" data-step="${id}">▶ 実行</button><span class="status"></span></div>
<pre class="source"><code class="hljs">${highlight(source, 'typescript')}</code></pre>
<pre class="output" hidden></pre>
</section>
`;
  }

  private renderFile(path: string): string {
    if (path.includes('..')) throw new Error(`不正なパスです: ${path}`);
    const source = readFileSync(resolve(process.cwd(), path), 'utf8');
    return `
<section class="step file">
<div class="step-head"><code>${path}</code></div>
<pre class="source"><code class="hljs">${highlight(source, languageOf(path))}</code></pre>
</section>
`;
  }

  /** ステップを実行して結果を返す。例外は ok=false として返し、HTTP 500 にはしない */
  async runStep(id: string): Promise<StepResult> {
    const step = findStep(id);
    if (!step) throw new NotFoundException(`ステップがありません: ${id}`);
    const logs: string[] = [];
    const started = Date.now();
    const requiresTenant = step.meta.requiresTenant ?? true;
    const tenant = requiresTenant ? currentTenant() : currentTenantOrNull();
    // 開始・終了をサーバのコンソールにも出す。ステップが固まったときに、どこまで進んだかを追えるようにする
    console.log(`[step] ${id} start tenant=${tenant ?? '-'}`);
    try {
      const result = await withTimeout(step.run({
        db: tenant ? this.db.forTenant(tenant) : (undefined as never),
        dbs: this.db,
        tenant: tenant ?? '',
        log: (line) => {
          logs.push(line);
          console.log(`[step] ${id} ${line}`);
        },
      }), STEP_TIMEOUT_MS);
      console.log(`[step] ${id} ok ${Date.now() - started}ms`);
      return { ok: true, step: id, tenant, logs, result: toJson(result), durationMs: Date.now() - started };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      logs.push(`エラー: ${message}`);
      console.error(`[step] ${id} failed ${Date.now() - started}ms: ${message.split('\n')[0]}`);
      return { ok: false, step: id, tenant, logs, error: message, durationMs: Date.now() - started };
    }
  }
}

/** ステップ実行の上限。超えたら失敗として返し、ブラウザ側が永遠に「実行中」にならないようにする */
const STEP_TIMEOUT_MS = 120_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${ms / 1000} 秒以内に完了しませんでした。サーバのログ（[step] 行）でどこまで進んだか確認してください`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** BigInt / Date を JSON にできる形へ */
function toJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
}

/** highlight.js でシンタックスハイライトした HTML を返す。未知の言語はエスケープのみ */
function highlight(code: string, lang: string | undefined): string {
  if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
  return escapeHtml(code);
}

function languageOf(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1);
  return { ts: 'typescript', sql: 'sql', prisma: 'prisma', md: 'markdown', json: 'json' }[ext] ?? 'plaintext';
}

// Prisma スキーマ用の最小限の文法（highlight.js には同梱されていない）
hljs.registerLanguage('prisma', (h) => ({
  keywords: { keyword: 'model generator datasource enum', type: 'String Boolean Int BigInt Float Decimal DateTime Json Bytes' },
  contains: [
    h.COMMENT('///?', '$'),
    h.QUOTE_STRING_MODE,
    { className: 'meta', begin: /@@?[\w.]+/ },
    { className: 'title.function', begin: /\b(env|autoincrement|dbgenerated|now|uuid|cuid)(?=\()/ },
  ],
}));

/** 目次。renderPage のたびに heading レンダラが h2 / h3 を積む */
const toc: { depth: number; id: string; text: string }[] = [];

function slugify(text: string): string {
  return text.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase();
}

// GFM アラート（> [!NOTE] など）のラベル。GitHub と同じ 5 種
const ALERT_LABELS: Record<string, string> = { note: 'メモ', tip: 'ヒント', important: '重要', warning: '注意', caution: '警告' };

marked.use({
  renderer: {
    // TUTORIAL.md 内のコードフェンス（```ts など）もハイライトする
    code({ text, lang }) {
      return `<pre><code class="hljs">${highlight(text, lang)}</code></pre>\n`;
    },
    // 見出しに id を付け、h2 / h3 を目次に積む
    heading({ tokens, depth, text }) {
      const id = slugify(text);
      if (depth === 2 || depth === 3) toc.push({ depth, id, text: escapeHtml(text) });
      return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    // 引用ブロックの先頭が [!WARNING] などなら、GitHub と同様に目立つ注意書きとして描画する
    blockquote({ tokens }) {
      const body = this.parser.parse(tokens);
      const m = /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(<\/p>\s*)?/.exec(body);
      if (!m) return `<blockquote>\n${body}</blockquote>\n`;
      const kind = m[1].toLowerCase();
      const rest = body.replace(m[0], m[2] ? '' : '<p>');
      return `<aside class="alert alert-${kind}"><p class="alert-title">${ALERT_LABELS[kind]}</p>${rest}</aside>\n`;
    },
  },
});

// 配色は highlight.js 同梱の GitHub テーマ（ライト / ダーク）をインライン化する
const HLJS_CSS = ['github.css', 'github-dark.css'].map((f) =>
  readFileSync(require.resolve(`highlight.js/styles/${f}`), 'utf8'),
);

const LAYOUT = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drizzle × TiDB チュートリアル</title>
<link rel="icon" href="data:,">
<style>
  :root { color-scheme: light dark; --fg: #1f2328; --bg: #fff; --muted: #59636e; --line: #d1d9e0; --code: #f6f8fa; --ok: #1a7f37; --ng: #cf222e; --accent: #0969da; }
  @media (prefers-color-scheme: dark) { :root { --fg: #e6edf3; --bg: #0d1117; --muted: #9198a1; --line: #3d444d; --code: #161b22; --ok: #3fb950; --ng: #f85149; --accent: #4493f8; } }
  body { margin: 0; font: 15px/1.7 -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; color: var(--fg); background: var(--bg); }
  header { position: sticky; top: 0; z-index: 1; display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; padding: .6rem 1.5rem; border-bottom: 1px solid var(--line); background: var(--bg); }
  header .title { font-weight: 700; margin-right: auto; }
  header label { color: var(--muted); font-size: .9em; }
  header select { font: inherit; padding: .2rem .4rem; }
  #zero { font-size: .85em; color: var(--muted); }
  .layout { display: grid; grid-template-columns: 260px minmax(0, 960px); gap: 2rem; max-width: 1280px; margin: 0 auto; padding: 0 1.5rem; }
  nav#toc { position: sticky; top: 3.2rem; align-self: start; max-height: calc(100vh - 3.2rem); overflow-y: auto; overflow-x: hidden; padding: 1.5rem 0; font-size: .9em; border-right: 1px solid var(--line); }
  nav#toc a { display: block; color: var(--muted); text-decoration: none; padding: .15rem .75rem .15rem 0; border-right: 2px solid transparent; margin-right: -1px; }
  nav#toc a.toc-3 { padding-left: 1rem; font-size: .92em; }
  nav#toc a:hover { color: var(--fg); } nav#toc a.active { color: var(--accent); border-right-color: var(--accent); font-weight: 600; }
  main { min-width: 0; padding: 1.5rem 0; }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; gap: 0; } nav#toc { position: static; max-height: none; border-right: 0; border-bottom: 1px solid var(--line); } }
  h1, h2, h3 { line-height: 1.3; scroll-margin-top: 3.5rem; } h2 { margin-top: 2.5rem; border-bottom: 1px solid var(--line); padding-bottom: .3rem; }
  pre, code { font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; }
  code { background: var(--code); padding: .1em .35em; border-radius: 4px; }
  pre { background: var(--code); padding: 1rem; border-radius: 6px; overflow-x: auto; } pre code { padding: 0; background: none; }
  table { border-collapse: collapse; width: 100%; font-size: .95em; } th, td { border: 1px solid var(--line); padding: .4rem .6rem; text-align: left; vertical-align: top; }
  .step { border: 1px solid var(--line); border-radius: 8px; margin: 1rem 0 1.5rem; overflow: hidden; }
  .step-head { display: flex; align-items: center; gap: .75rem; padding: .5rem .75rem; background: var(--code); border-bottom: 1px solid var(--line); }
  .step-head code { background: none; color: var(--muted); margin-right: auto; }
  .step pre { margin: 0; border-radius: 0; }
  .step .source { max-height: 480px; overflow: auto; }
  .step .output { border-top: 1px solid var(--line); max-height: 480px; overflow: auto; white-space: pre-wrap; }
  button.run { font: inherit; font-weight: 600; padding: .3rem .9rem; border-radius: 6px; border: 1px solid var(--accent); background: var(--accent); color: #fff; cursor: pointer; }
  button.run:disabled { opacity: .5; cursor: progress; }
  .status { font-size: .85em; } .status.ok { color: var(--ok); } .status.ng { color: var(--ng); }
  blockquote { margin: 0; padding: .1rem 1rem; border-left: 4px solid var(--line); color: var(--muted); }
  .alert { margin: 1rem 0; padding: .5rem 1rem; border-left: 4px solid var(--alert); border-radius: 4px; background: color-mix(in srgb, var(--alert) 6%, transparent); }
  .alert p { margin: .4rem 0; } .alert-title { font-weight: 700; color: var(--alert); }
  .alert-note { --alert: #0969da; } .alert-tip { --alert: #1a7f37; } .alert-important { --alert: #8250df; } .alert-warning { --alert: #9a6700; } .alert-caution { --alert: #cf222e; }
  @media (prefers-color-scheme: dark) { .alert-note { --alert: #4493f8; } .alert-tip { --alert: #3fb950; } .alert-important { --alert: #ab7df8; } .alert-warning { --alert: #d29922; } .alert-caution { --alert: #f85149; } }
  ${HLJS_CSS[0]}
  @media (prefers-color-scheme: dark) { ${HLJS_CSS[1]} }
  .hljs { background: transparent; padding: 0; }
</style>
</head>
<body>
<header>
  <span class="title">Drizzle × TiDB チュートリアル</span>
  <label>テナント <select id="tenant"></select></label>
  <span id="zero"></span>
</header>
<div class="layout">
<nav id="toc">
{{toc}}
</nav>
<main>{{body}}</main>
</div>
<script>
(async () => {
  // スクロール位置に応じて目次の現在位置をハイライトする
  const links = new Map([...document.querySelectorAll('#toc a')].map((a) => [a.getAttribute('href').slice(1), a]));
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      links.forEach((a) => a.classList.remove('active'));
      links.get(e.target.id)?.classList.add('active');
    });
  }, { rootMargin: '-10% 0px -80% 0px' });
  document.querySelectorAll('main h2[id], main h3[id]').forEach((h) => observer.observe(h));

  const sel = document.getElementById('tenant');
  const zero = document.getElementById('zero');
  async function refresh() {
    const s = await (await fetch('/api/status')).json();
    const current = sel.value || localStorage.getItem('tenant') || s.tenants[0] || '';
    sel.innerHTML = s.tenants.map((t) => '<option' + (t === current ? ' selected' : '') + '>' + t + '</option>').join('');
    zero.textContent = s.provisioned
      ? 'TiDB Cloud Zero: 失効 ' + (s.expiresAt || '?').slice(0, 10) + (s.claimUrl ? ' · ' : '')
      : '未プロビジョニング（00 を実行してください）';
    if (s.provisioned && s.claimUrl) { const a = document.createElement('a'); a.href = s.claimUrl; a.target = '_blank'; a.textContent = 'claimして永続化'; zero.appendChild(a); }
  }
  sel.addEventListener('change', () => localStorage.setItem('tenant', sel.value));
  await refresh();
  document.querySelectorAll('button.run').forEach((btn) => btn.addEventListener('click', async () => {
    const section = btn.closest('.step');
    const status = section.querySelector('.status');
    const out = section.querySelector('.output');
    btn.disabled = true; status.textContent = '実行中…'; status.className = 'status';
    const startedAt = Date.now();
    const ticker = setInterval(() => { status.textContent = '実行中… ' + Math.round((Date.now() - startedAt) / 1000) + 's'; }, 1000);
    try {
      // サーバ側の上限 (120 秒) より少し長く待ってから打ち切る
      const res = await fetch('/api/steps/' + btn.dataset.step, { method: 'POST', headers: sel.value ? { 'x-tenant-id': sel.value } : {}, signal: AbortSignal.timeout(130000) });
      const r = await res.json();
      const lines = (r.logs || []).map((l) => '# ' + l);
      if (r.result !== undefined) lines.push('', JSON.stringify(r.result, null, 2));
      if (r.message && !r.logs) lines.push('エラー: ' + r.message);
      out.textContent = lines.join('\\n'); out.hidden = false;
      status.textContent = (r.ok ? '成功' : '失敗') + ' · ' + (r.durationMs ?? '?') + 'ms' + (r.tenant ? ' · ' + r.tenant : '');
      status.className = 'status ' + (r.ok ? 'ok' : 'ng');
      if (btn.dataset.step === '00-provision') await refresh();
    } catch (e) {
      out.textContent = (e && e.name === 'TimeoutError' ? '応答がありません。サーバのログ（[step] 行）を確認してください。\\n' : '') + String(e);
      out.hidden = false; status.textContent = '失敗'; status.className = 'status ng';
    }
    clearInterval(ticker);
    btn.disabled = false;
  }));
})();
</script>
</body>
</html>`;
