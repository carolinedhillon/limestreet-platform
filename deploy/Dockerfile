FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /opt/limestreet
COPY --chown=node:node release/ ./
ENV NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node", "deploy/start.cjs"]
