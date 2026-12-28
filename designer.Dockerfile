# Room Designer, where you draw your rooms. Its newest version is checked for on every build.
FROM node:24-alpine AS build
WORKDIR /app
ADD https://github.com/siddhesh1008/room-designer/archive/refs/heads/main.tar.gz /tmp/designer.tar.gz
RUN tar xzf /tmp/designer.tar.gz --strip-components=1 && npm ci && npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
