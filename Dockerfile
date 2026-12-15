FROM node:22-slim

ENV NODE_ENV=production \
    PNPM_HOME=/pnpm \
    PATH="/pnpm:$PATH"

RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY corpus ./corpus
COPY security ./security
COPY fixtures ./fixtures
COPY training/prompts ./training/prompts
COPY evaluation ./evaluation

RUN pnpm install --frozen-lockfile && pnpm build && chown -R node:node /app

USER node

EXPOSE 8091

CMD ["node", "packages/web/dist/cli.js", "--mock", "--port", "8091"]
