# Deepest Hole World server: one small process, no npm dependencies (see DEPLOY.md).
FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY src ./src
ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 DATA_DIR=/data
EXPOSE 8787
# Runs as root so it can write to a freshly mounted volume at /data (Fly.io mounts them root-owned).
CMD ["node", "server.mjs"]
