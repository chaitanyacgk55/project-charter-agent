# ─── Stage 1: install production dependencies ────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

# ─── Stage 2: runtime image ──────────────────────────────────────────────
FROM node:20-alpine
WORKDIR /app

# Copy only what the server actually needs at runtime.
COPY --from=deps /app/node_modules ./node_modules
COPY package*.json      ./
COPY scripts/           ./scripts/
COPY .claude/agents/    ./.claude/agents/
COPY public/            ./public/
COPY samples/           ./samples/

# Writable dirs — PVC is mounted at the same paths at runtime; this creates
# empty mountpoints owned by the node user so the image works without a PVC too.
RUN mkdir -p /app/uploads /app/reports /app/reports/.cache \
 && chown -R node:node /app

USER node
EXPOSE 5858

# The server already honours the PORT env var (falls back to 5858).
CMD ["node", "scripts/server.js"]
