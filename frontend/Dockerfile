FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_MAPS_BROWSER_API_KEY
ARG NEXT_PUBLIC_MAPS_MAP_ID=DEMO_MAP_ID
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY NEXT_PUBLIC_MAPS_BROWSER_API_KEY=$NEXT_PUBLIC_MAPS_BROWSER_API_KEY NEXT_PUBLIC_MAPS_MAP_ID=$NEXT_PUBLIC_MAPS_MAP_ID NEXT_TELEMETRY_DISABLED=1
# Give every rebuilt image a stable identity so open tabs can detect a new release.
RUN NEXT_DEPLOYMENT_ID="$(node -p 'require("node:crypto").randomUUID()')" npm run build
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
