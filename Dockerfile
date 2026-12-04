FROM node:22-bookworm-slim

WORKDIR /app

# Python + edge-tts for Edge Neural voices
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip python-is-python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && pip3 install --no-cache-dir --break-system-packages edge-tts

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
EXPOSE 3001

CMD ["npm", "start"]
