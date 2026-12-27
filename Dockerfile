FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY shared ./shared

WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps
COPY client ./
RUN npm run build

WORKDIR /app/admin
COPY admin/package*.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps
COPY admin ./
RUN npm run build

WORKDIR /app/auth
COPY auth/package*.json ./
RUN npm install --no-audit --no-fund --legacy-peer-deps
COPY auth ./
RUN npm run build

WORKDIR /app
COPY server ./server
COPY scripts ./scripts
COPY tests ./tests

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server/index.oss.js"]