# Stage 1: Build the React Dashboard
FROM node:22-alpine AS dashboard-builder
WORKDIR /app/dashboard
COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard/ .
RUN npm run build

# Stage 2: Core Server & Runtime
FROM node:22-alpine
WORKDIR /app/server

# Install backend dependencies (skip dev tools)
COPY server/package*.json ./
RUN npm ci --omit=dev

# Copy backend context
COPY server/ .

# Bridge the Dashboard Dist to the backend exact relative path
WORKDIR /app
COPY --from=dashboard-builder /app/dashboard/dist ./dashboard/dist

# Ensure persistence volumes exist
RUN mkdir -p /app/data
VOLUME /app/data

EXPOSE 3000

# Health tracking
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Launch the Enterprise Fastify Engine
WORKDIR /app/server
CMD ["node", "src/index.js"]
