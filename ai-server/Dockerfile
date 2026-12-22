FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
USER node
ENV HOST=0.0.0.0
EXPOSE 8787
CMD ["node", "--import", "tsx", "src/server.ts"]
