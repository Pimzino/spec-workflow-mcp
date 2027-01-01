# Build stage
FROM node:26-alpine AS builder
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install all dependencies (including devDependencies for build)
RUN npm ci

# Copy source files
COPY src ./src
COPY docs/CLIENTS.md ./docs/CLIENTS.md
COPY scripts ./scripts
COPY tsconfig.json ./tsconfig.json
COPY vitest.config.ts ./vitest.config.ts

# Build the application (increase heap size for Vite build)
RUN NODE_OPTIONS="--max-old-space-size=4096" npm run build

# Runtime stage
FROM node:26-alpine
WORKDIR /app

# Install dumb-init for proper signal handling
RUN apk add --no-cache dumb-init

# Copy only production files
COPY --from=builder /app/package*.json ./
# Also without the optional ones: npm counts our development tools as such, because a library could work with them
RUN npm ci --omit=dev --omit=optional

# Copy built application
COPY --from=builder /app/dist ./dist

# The dashboard shows it
COPY CHANGELOG.md ./

RUN mkdir -p /workspace /workspace/.spec-workflow-mcp

# Change ownership of the app directory to the node user (uid=1000)
RUN chown -R node:node /app /workspace

# Switch to non-root user for security
USER node

WORKDIR /workspace

# Security: Set environment variables for secure defaults
ENV SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp
ENV NODE_ENV=production

# Docker networking: Bind to 0.0.0.0 inside container (required for port forwarding to work)
# From in here, the dashboard cannot see who reaches the port. So it only starts when you choose a login,
# such as -e SPEC_WORKFLOW_AUTH=password, or when docker-compose.yml says that only this computer does.
ENV SPEC_WORKFLOW_BIND_ADDRESS=0.0.0.0

EXPOSE 5000

# Use dumb-init to handle signals properly
ENTRYPOINT ["dumb-init", "--"]

# Run as non-root user with secure defaults
# Use shell form for CMD to enable environment variable expansion
CMD node /app/dist/index.js --dashboard --port ${DASHBOARD_PORT:-5000}
