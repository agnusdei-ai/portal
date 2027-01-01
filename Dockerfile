# Server secrets are read from the environment at run time and never enter the
# image. NEXT_PUBLIC_* values are compiled into the client, so they are build args.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SOCURE_DOCV_SDK_URL
RUN npm run build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/tools/retention.mjs ./tools/
USER node
EXPOSE 3000
CMD ["node", "server.js"]
