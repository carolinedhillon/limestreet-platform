FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /opt/limestreet-business
RUN chown node:node /opt/limestreet-business

COPY --chown=node:node release/package.json release/package-lock.json ./
USER node
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --chown=node:node release/ ./

ENV NODE_ENV=production PORT=8080 BIND_ADDRESS=0.0.0.0 TLS_MODE=ingress
EXPOSE 8080
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node scripts/server.mjs"]
