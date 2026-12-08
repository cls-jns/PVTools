# PVTools as a Home Assistant add-on: one container, the Node backend serves
# the frontend, relays PVGIS requests, reads the Home Assistant statistics
# and stores the scenarios in /data.
# The Node image is set here on purpose: the Supervisor passes its own base
# image (without Node) as BUILD_FROM, so that argument is not used.
FROM node:22-alpine AS builder
ARG REPOSITORY=https://github.com/cls-jns/PVTools
ARG BRANCH=main
RUN apk add --no-cache git
# changes whenever the branch gets a new commit, so a rebuild fetches it
ADD https://api.github.com/repos/cls-jns/PVTools/commits/${BRANCH} /tmp/commit.json
RUN git clone --depth 1 --branch "${BRANCH}" "${REPOSITORY}" /src
WORKDIR /src/pvtools
RUN npm ci --no-audit --no-fund && PVTOOLS_ADDON=1 npm run build
WORKDIR /src/backend
RUN npm ci --no-audit --no-fund && npm run compile-ts && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
COPY --from=builder /src/backend/node_modules /app/node_modules
COPY --from=builder /src/backend/dist /app/dist
COPY --from=builder /src/pvtools/dist /app/public
ENV NODE_ENV=development \
    REQUEST_PORT=8099 \
    STATIC_DIR=/app/public \
    DATA_DIR=/data
EXPOSE 8099
CMD ["node", "dist/index.js"]
