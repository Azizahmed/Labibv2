# Labib relay. Build from the repository root:
#   docker build -f labib/relay/Dockerfile -t labib-relay .
FROM node:22-slim
ENV NODE_ENV=production
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable
WORKDIR /app
# the whole workspace (the lockfile lists every project); only the relay and what it needs is installed
COPY . .
RUN pnpm install --frozen-lockfile --filter "@labib/relay..." --prod=false
USER node
EXPOSE 8080
CMD ["labib/relay/node_modules/.bin/tsx", "labib/relay/src/main.ts"]
