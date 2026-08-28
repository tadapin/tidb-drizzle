# AWS Lambda（コンテナイメージ + Lambda Web Adapter）用。他のコンテナ環境でもそのまま動く。
# devDependencies (Nest CLI, drizzle-kit) も含めた単一ステージ。マイグレーションはアプリ内の migrate() で適用する。
FROM node:22-slim

# AWS Lambda Web Adapter。Lambda 上でだけ有効になり、HTTP サーバのまま Lambda で動かせる。
# Lambda 以外の環境では単なるファイルとして無視される
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:0.9.0 /lambda-adapter /opt/extensions/lambda-adapter
ENV AWS_LWA_PORT=8080

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/main"]
