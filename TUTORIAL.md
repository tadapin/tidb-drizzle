# Drizzle ORM × TiDBチュートリアル（NestJS）

このページは実行可能なチュートリアルです。各ステップのコードは `src/steps/` にある **実際に実行されるファイルそのもの** を表示しています。「▶ 実行」を押すと、右上で選択中のテナントのデータベースに対してそのコードが動き、ログと戻り値が表示されます。

上から順に実行してください。00と02以外は、選択中のテナントにだけ影響します。

## 00. TiDB Cloud Zeroのプロビジョニング

[TiDB Cloud Zero](https://docs.pingcap.com/tidbcloud/) は、無認証のAPI 1回で作れる使い捨てのTiDBです。

このステップは `.env` を生成し、テナント用データベース `tenant_acme` と `tenant_globex` を作ります。すでに `.env` があればインスタンスは作り直しません。CLIから `npm run provision` を実行しても同じです。

> [!WARNING]
> Zeroインスタンスは作成から30日で失効します。失効後は `rm .env && npm run provision` で作り直してください。データを残したい場合は、失効前にヘッダの「claimして永続化」から通常のTiDB Cloud Starterに転換します。

<!-- run: 00-provision -->

## 01. 接続とTLSの確認

Drizzleは自前の接続層を持たず、`mysql2` のプールをそのまま使います。接続先、TLS、プール設定はすべて `mysql2` の `createPool()` に渡すオプションで行います。Drizzleには `drizzle({ client: pool, relations })` でプールを渡すだけです。

<!-- file: src/db/client.ts -->

ポイント：

- TiDB Cloud Starter/Zeroの公開エンドポイントは公的CAの証明書を使うため、CAファイルを配布する必要はない。`rejectUnauthorized: true` で検証だけ有効にする
- BIGINT列はスキーマで `{ mode: 'bigint' }` にし、JavaScriptの `bigint` として受け取る（`number` では2^53を超える値の精度が落ちる）
- `createPool` に `supportBigNumbers: true, bigNumberStrings: false` を明示する。Drizzle 1.0 rcは `drizzle()` の中で `pool.config.supportBigNumbers` を立てるが、mysql2のプールには効かない
- マイグレーションもアプリ内の `migrate()` で行うため、CLI用の接続文字列やTLSパラメータは不要

> [!CAUTION]
> `supportBigNumbers` をプール側に明示しないと、mysql2が2^53を超えるBIGINTを精度の落ちた `number` で返し、Drizzleはそれを `BigInt()` に変換して返します。型は `bigint` なのに値が壊れているため気付きにくく、AUTO_RANDOMのidで実際に発生しました（`8070450532247928833` が `8070450532247928832` になる）。また `bigNumberStrings: true` にすると `insertId` が文字列になり、AUTO_RANDOM行の `$returningId()` がメモリ枯渇で落ちます。AUTO_RANDOMテーブルでは `$returningId()` を使わないでください。

<!-- run: 01-connect -->

## スキーマ定義と型生成

`src/db/schema.ts` がモデル定義の唯一の定義元です。TypeScriptのコードそのものがスキーマで、ここからdrizzle-kitがマイグレーションSQLを生成し、drizzle-ormが型を導出します。コード生成のステップはありません。

<!-- file: src/db/schema.ts -->

### テーブル定義と実装の乖離を防ぐ仕組み

- 型はスキーマ定義から直接導出される：`db.query.users.findMany()` や `db.select().from(users)` の戻り値型は `schema.ts` の列定義から計算される。コード生成のステップが無いので、生成忘れによる乖離が起きない
- マイグレーションはスナップショット比較で生成される：`drizzle-kit generate` は前回のスナップショットと現在の `schema.ts` を比較する。スナップショットは `migrations/*/snapshot.json` にあり、実DBには接続しない

### カラムをリネームしたときに何が起きるか

`email` を `mail` に変えたとします。

1. `schema.ts` のプロパティ名と列名を書き換えると、その場で `email` を参照している箇所がコンパイルエラーになる（生成ステップを挟まない）
2. `npx drizzle-kit generate` を実行すると、リネームか「削除と追加」かを対話的に聞かれる。リネームを選ぶと `RENAME COLUMN` のSQLが生成される
3. `npm run migrate` で全テナントに適用する

Prismaと違い、リネームをマイグレーション生成時に判定できる点が特徴です。ただし対話が必要なので、CIで自動生成する運用には向きません。

### TiDB固有DDLの扱い

| 機能 | schema.tsでの宣言 | マイグレーションSQL | 次回generateへの影響 |
| --- | --- | --- | --- |
| 生成列 `users.plan` | `.generatedAlwaysAs(sql\`...\`, { mode: 'virtual' })` | **drizzle-kitが生成する**（手編集不要） | なし |
| TTL（`events`） | 表現しない | `TTL = created_at + INTERVAL 7 DAY` を手編集 | なし |
| AUTO_RANDOM（`events.id`） | `.autoincrement()`。insert時は `id: autoRandomId()` を明示 | `AUTO_RANDOM` に手編集 | なし |

> [!NOTE]
> drizzle-kitはスナップショット同士を比較するため、SQLを手編集しても次回の `generate` に差分として現れません。Prismaのように実DBを読んでdriftを報告する仕組みは無く、その代わり手編集が「無かったこと」になる心配もありません。ただし `drizzle-kit push`（スキーマを直接DBに反映する開発用コマンド）は実DBと比較します。手編集したDDLを上書きしようとするので、このプロジェクトでは `push` を使いません。

AUTO_RANDOM列を `.autoincrement()` と宣言しておくと、insertの型で `id` が省略可能になります。

> [!WARNING]
> Drizzleは `values()` で省略した列に `DEFAULT` キーワードを渡します。しかしTiDBのAUTO_RANDOM列は `DEFAULT` を受け付けず、`Field 'id' doesn't have a default value` になります。`NULL` を渡すと採番されるので、`schema.ts` の `autoRandomId()`（中身は `NULL` のSQL断片）を `id` に明示します。AUTO_INCREMENT列は `DEFAULT` で問題ありません。

## 02. マイグレーション

Drizzleのmigratorはライブラリ関数なので、CLIを起動せずアプリ内から呼べます。テナント別データベース構成では、テナントごとにプールを作って `migrate()` を順に呼ぶだけです。適用済みの記録は各DBの `__drizzle_migrations` テーブルに残ります。

<!-- file: src/migrate.ts -->

開発時の流れ：

1. `src/db/schema.ts` を編集する
2. `npx drizzle-kit generate --name <name>` でマイグレーションSQLを生成する（DB接続不要）
3. 生成された `migrations/<timestamp>_<name>/migration.sql` を確認し、必要ならTiDB固有DDLを手編集する
4. `npm run migrate` で全テナントに適用する

初回マイグレーションのSQL（手編集箇所は `[手編集]` コメント付き）：

<!-- file: migrations/20260828022858_init/migration.sql -->

<!-- run: 02-migrate -->

## 03. データの登録

親（users）を1件作り、子（posts）と孫（comments）をトランザクションの中で順に登録します。Drizzleにはネストしたcreateが無いので、親子をまとめる単位は自分でトランザクションとして書きます。最後に追記専用のeventsを配列insertで一括登録します。

<!-- run: 03-insert -->

## 04. クエリ

Drizzleには2つのクエリAPIがあります。`db.query.<table>`（Relational Queries）はリレーション定義に沿ってネストした結果を組み立て、`db.select()`（selectビルダー）はSQLに近い形で書けます。

> [!CAUTION]
> Relational Queriesの `with`（ネスト取得）は、Drizzle 1.0では `LEFT JOIN LATERAL` を使うSQLを生成します。TiDB（v8.5時点）はLATERAL派生テーブルに対応していないため、構文エラーになります。このステップでは実際に失敗させて確認したうえで、代替として「3クエリでアプリ側で組み立てる」方法と「相関サブクエリ + `JSON_ARRAYAGG` で1クエリにまとめる」方法を示します。`with` を使わない `findMany` / `findFirst` は問題なく動きます。
>
> 安定版の0.45では `drizzle({ mode: 'planetscale' })` にすると相関サブクエリが生成され、TiDBでもネスト取得が動きます。1.0にはこのモードがありません。

<!-- run: 04-query -->

## 05. 更新と削除（外部キーのCASCADE）

TiDBはv6.6以降で外部キー制約をサポートしています。`schema.ts` の `.references()` がFK制約として生成され、削除の連鎖はDB側で行われます。`update` / `delete` は更新後の行を返さないので、必要なら読み直します。

<!-- run: 05-update-delete -->

## 06. トランザクション

TiDBの既定は悲観的トランザクションで、MySQLと同じ書き方で使えます。楽観的トランザクションに切り替えた場合は、競合がCOMMIT時にエラーとして返るため、アプリ側でリトライを組む必要があります。

<!-- run: 06-transaction -->

## 07. コネクションプーリング

テナントごとに1つの `mysql2` プール（= 1つのDrizzleインスタンス）を `DbService` が保持します。

<!-- file: src/db/db.service.ts -->

<!-- run: 07-pooling -->

## 08. 生SQL

`sql` タグでパラメータ付きの生SQLを書き、`db.execute()` で実行します。

> [!NOTE]
> mysql2ドライバの `db.execute()` は、SELECTでも戻り値の型が `ResultSetHeader` 固定で、行の型を指定できません。このプロジェクトでは `src/db/client.ts` の `rows<T>()` で型を付けています。

<!-- run: 08-raw-sql -->

## 09. TiDB固有機能

`SHOW CREATE TABLE` でAUTO_RANDOMとTTLの設定を確認します。TTLジョブの実行状況は `mysql.tidb_ttl_table_status` で、JSON生成列のインデックスが使われることは `EXPLAIN` で確かめます。

<!-- run: 09-tidb-features -->

## 10. テナント分離

テナントは `x-tenant-id` ヘッダで指定し、ミドルウェアが `AsyncLocalStorage` に格納します。サービス層はどこからでも `currentTenant()` で取り出せます。

<!-- file: src/tenant/tenant.middleware.ts -->

<!-- file: src/tenant/tenant.context.ts -->

<!-- run: 10-tenant-isolation -->

## 11. リセット

選択中のテナントの全テーブルを空にします。他のテナントには影響しません。

<!-- run: 11-reset -->

## 12. REST API（NestJSのリソース構成）

ここまでのステップはチュートリアル用の関数でしたが、実際のアプリではNestJSのModule / Controller / Service / DTOにDrizzleを組み込みます。このプロジェクトでは `users` と `posts`（コメントは `posts` 配下）の2リソースを、その構成で実装しています。

| メソッドとパス | 内容 |
| --- | --- |
| `GET /api/users` | ユーザー一覧（投稿数付き） |
| `POST /api/users` | ユーザー作成 |
| `GET /api/posts` | 投稿一覧（著者とコメント数付き）。クエリ `published`、`take`、`cursor` で絞り込みとページング |
| `GET /api/posts/:id` | 投稿詳細（コメント一覧付き） |
| `POST /api/posts` | 投稿作成 |
| `POST /api/posts/:id/comments` | コメント追加 |
| `DELETE /api/posts/:id` | 投稿削除（コメントはCASCADE） |

すべて `x-tenant-id` ヘッダでテナントを指定します。

### Serviceでのモデル型の使い方

Drizzleでは、クエリの戻り値型がスキーマ定義とクエリの内容から自動で導出されます。Prismaの `GetPayload` のようなユーティリティ型を書く必要はなく、Serviceの戻り値型は `Awaited<ReturnType<...>>` で取り出せます。

一覧はselectビルダーでJOINと相関サブクエリ（`db.$count()`）を組んでいます。詳細はRelational Queriesの `with` が使えないため、JOINで著者を付けた投稿と、コメント一覧の2クエリで組み立てます。どちらもselectした列だけが戻り値型に現れるので、列を増減すればControllerやフロントエンドの型もそれに追従します。テナントの解決は `private get db()` に閉じ込め、各メソッドはテナントを意識しません。

<!-- file: src/posts/posts.service.ts -->

### DTOとバリデーション

リクエストボディは `class-validator` のデコレータ付きDTOで受けます。検証するのは `main.ts` で登録した `ValidationPipe` です。DTOのフィールド名をスキーマのプロパティ名と揃えておくと、Serviceで `.values(dto)` のまま渡せます。

<!-- file: src/posts/posts.dto.ts -->

<!-- file: src/posts/posts.controller.ts -->

> [!NOTE]
> BIGINT列のidはJavaScriptの `number` で安全に表せない（2^53 を超える）ため、`bigint` モードで受け取ります。`bigint` は `JSON.stringify` できないので、APIでは文字列として受け渡します。レスポンスは `src/common/bigint.interceptor.ts` が変換し、リクエストは `ParseBigIntPipe` とDTOの `@IsNumberString()` で受けます。

<!-- run: 12-rest-api -->

## トラブルシューティング

| 症状 | 原因と対処 |
| --- | --- |
| idが `number` で返り、大きな値が丸められる | `createPool` に `supportBigNumbers: true, bigNumberStrings: false` が無い。`src/db/client.ts` を参照 |
| `drizzle-kit generate` が「No schema changes」なのにDBと合わない | 手編集したSQLが適用されていないか、`push` で上書きされた。`__drizzle_migrations` と `SHOW CREATE TABLE` を確認する |
| 接続が拒否される | Zeroは30日で失効する。`rm .env && npm run provision` で作り直す |
