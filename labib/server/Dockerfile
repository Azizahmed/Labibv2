# Labib server (API and provisioning worker). Build from the repository root:
#   docker build -f labib/server/Dockerfile -t labib-server .
# On CranL: an app built from this repository with dockerfile_path labib/server/Dockerfile, port 8080.
FROM node:22-slim
ENV NODE_ENV=production
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable
WORKDIR /app
# the whole workspace (the lockfile lists every project); only the server and what it needs is installed
COPY . .
RUN pnpm install --frozen-lockfile --filter "@labib/server..." --prod=false
USER node
EXPOSE 8080
CMD ["labib/server/node_modules/.bin/tsx", "labib/server/src/main.ts"]
