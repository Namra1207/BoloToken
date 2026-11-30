FROM node:22-alpine AS build

WORKDIR /app

COPY package.json ./
# The repository does not currently commit a yarn.lock, so resolve dependencies
# without --frozen-lockfile. Commit a lockfile later for fully reproducible builds.
RUN corepack enable && yarn install --non-interactive

COPY . .
RUN yarn build

FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
