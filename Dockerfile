FROM node:24-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY ml/requirements.txt ml/requirements.txt
RUN pip install --no-cache-dir -r ml/requirements.txt
COPY api api
COPY ml/app.py ml/model.py ml/
COPY tools/start-cloud.sh tools/start-cloud.sh
ENV BIND_HOST=0.0.0.0 ML_URL=http://127.0.0.1:5055 NODE_ENV=production
CMD ["sh", "tools/start-cloud.sh"]
