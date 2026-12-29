FROM node:22-alpine AS base
WORKDIR /app

# Copy backend manifest & prisma schema first for layer caching
COPY backend/package*.json ./backend/
COPY prisma ./prisma/

RUN cd backend && npm install --omit=dev && npx prisma generate --schema=../prisma/schema.prisma

# Copy application source & frontend assets
COPY backend/src ./backend/src
COPY frontend ./frontend

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["sh", "-c", "cd backend && npx prisma migrate deploy --schema=../prisma/schema.prisma && node src/server.js"]
