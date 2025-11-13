# Multi-stage build for Next.js Web App

# Stage 1: Dependencies
FROM node:20-alpine AS deps
WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./
COPY packages/web-app/package.json ./packages/web-app/
COPY packages/shared-types/package.json ./packages/shared-types/

# Install dependencies
RUN npm ci

# Stage 2: Builder
FROM node:20-alpine AS builder
WORKDIR /app

# Copy dependencies from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/web-app/node_modules ./packages/web-app/node_modules
COPY --from=deps /app/packages/shared-types/node_modules ./packages/shared-types/node_modules

# Copy source code
COPY packages/web-app ./packages/web-app
COPY packages/shared-types ./packages/shared-types
COPY tsconfig.json ./

# Build shared types first
WORKDIR /app/packages/shared-types
RUN npm run build

# Build web app
WORKDIR /app/packages/web-app
ARG NEXT_PUBLIC_WEBSOCKET_URL
ENV NEXT_PUBLIC_WEBSOCKET_URL=$NEXT_PUBLIC_WEBSOCKET_URL
RUN npm run build

# Stage 3: Runner
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV production

# Create non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy built application
COPY --from=builder /app/packages/web-app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/packages/web-app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/packages/web-app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

ENV PORT 3000
ENV HOSTNAME "0.0.0.0"

CMD ["node", "server.js"]
