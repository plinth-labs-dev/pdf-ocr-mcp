# Used by MCP directories (e.g. Glama) to build and inspect the server.
# Listing tools works without APIFY_TOKEN; reading documents needs it at runtime.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
ENTRYPOINT ["node", "src/index.js"]
