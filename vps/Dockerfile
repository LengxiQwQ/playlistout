FROM node:22-alpine AS builder

RUN apk add --no-cache python3 make g++

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev

FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8788
ENV DB_PATH=/data/playlistout-stats.db

COPY --from=builder /app/node_modules ./node_modules
COPY package.json ./
COPY dist/server.mjs ./dist/server.mjs

RUN mkdir -p /data && chown -R node:node /data /app
USER node

EXPOSE 8788

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8788/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.mjs"]
