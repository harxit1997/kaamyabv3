# ---- Stage 1: build the React frontend ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY vite.config.js ./
COPY web ./web
RUN npm run build

# ---- Stage 2: run the API, which also serves the built frontend ----
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY server ./server
COPY --from=build /app/web/dist ./web/dist
RUN mkdir -p /app/data
EXPOSE 3000
CMD ["node", "--no-warnings", "server/index.js"]
