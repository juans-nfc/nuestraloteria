FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=5070 DB_FILE=/data/loteria.db
RUN apk add --no-cache tzdata && mkdir /data && chown node:node /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js db.js voice.js ./
COPY public ./public
USER node
VOLUME /data
EXPOSE 5070
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- http://127.0.0.1:5070/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
