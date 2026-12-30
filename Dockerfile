# One image for both processes. It runs once as web app and once as bridge, see README.
FROM node:26-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM rclone/rclone:1.76.0 AS rclone

FROM node:26-bookworm-slim
# rclone and the mail client need the root certificates, which the slim image lacks
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DATA_DIR=/data
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/src ./src
# Only these two belong to the unprivileged user; a new volume takes over the owner of /data
RUN mkdir -m 700 /data && chown -R node:node /data .next
USER node
VOLUME /data
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3100"]
